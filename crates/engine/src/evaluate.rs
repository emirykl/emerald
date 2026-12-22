//! The reconciliation itself: `index = B0 + received + minted - sent - burned
//! - clawed back`, compared with the contract's own reading at L1.

use crate::model::*;
use crate::normalize::{normalize, Normalized};
use crate::{EngineError, Result, RULE_VERSION, SCHEMA_VERSION};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet, HashMap};

pub fn sha256_hex(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

pub fn check_versions(schema: &str, rule: &str) -> Result<()> {
    let major = |v: &str| v.split('.').next().unwrap_or_default().to_owned();
    if major(schema) != major(SCHEMA_VERSION) {
        return Err(EngineError::new(
            "SCHEMA_UNSUPPORTED",
            format!("schema {schema} is not compatible with {SCHEMA_VERSION}"),
        ));
    }
    if rule != RULE_VERSION {
        return Err(EngineError::new(
            "RULE_UNSUPPORTED",
            format!("rule version {rule} cannot be replayed with {RULE_VERSION}"),
        ));
    }
    Ok(())
}

pub fn digest(report: &Report) -> Result<String> {
    let mut unsigned = report.clone();
    unsigned.report_digest = String::new();
    serde_json::to_vec(&unsigned)
        .map(|bytes| sha256_hex(&bytes))
        .map_err(|e| EngineError::new("SERIALIZATION", e.to_string()))
}

/// Events in range, in ledger order, without duplicates.
fn select<'a>(input: &'a EvaluationInput, counts: &mut EventCounts) -> Result<Vec<&'a RawEvent>> {
    let mut seen: HashMap<&str, &RawEvent> = HashMap::new();
    let mut selected: Vec<&RawEvent> = Vec::new();
    for event in &input.events {
        if let Some(previous) = seen.insert(&event.event_id, event) {
            if previous != event {
                return Err(EngineError::new(
                    "EVENT_CONFLICT",
                    format!("event {} has two different contents", event.event_id),
                ));
            }
            counts.duplicates += 1;
            continue;
        }
        if event.contract_id != input.token_id {
            counts.other_contract += 1;
        } else if !event.successful {
            counts.failed_transactions += 1;
        } else if event.ledger <= input.coverage.from_ledger
            || event.ledger > input.coverage.to_ledger
        {
            counts.outside_range += 1;
        } else {
            if let Some(last) = selected.last() {
                if (last.ledger, &last.event_id) > (event.ledger, &event.event_id) {
                    return Err(EngineError::new(
                        "EVENT_ORDER",
                        format!("event {} is out of order", event.event_id),
                    ));
                }
            }
            selected.push(event);
        }
    }
    Ok(selected)
}

fn observation_matches(input: &EvaluationInput, o: &Observation) -> Result<bool> {
    if o.token_id != input.token_id || o.holder != input.holder {
        return Err(EngineError::new(
            "INVALID_INPUT",
            "an observation belongs to another token or holder",
        ));
    }
    Ok(o.network_id == input.network.id)
}

pub fn evaluate(input: &EvaluationInput) -> Result<Report> {
    check_versions(&input.schema_version, &input.rule_version)?;
    let coverage = &input.coverage;
    let mut reasons = BTreeSet::new();

    // Preconditions on the two anchors.
    let baseline = input.baseline.as_ref();
    let observation = input.observation.as_ref();
    if baseline.is_none() {
        reasons.insert(ReasonCode::BaselineMissing);
    }
    if observation.is_none() {
        reasons.insert(ReasonCode::BalanceUnreadable);
    }
    for o in baseline
        .into_iter()
        .chain(observation)
        .chain(&input.checkpoints)
    {
        if !observation_matches(input, o)? {
            reasons.insert(ReasonCode::NetworkMismatch);
        }
    }
    if let (Some(b), Some(o)) = (baseline, observation) {
        if o.ledger <= b.ledger
            || coverage.from_ledger != b.ledger
            || coverage.to_ledger != o.ledger
            || o.decimals != b.decimals
        {
            reasons.insert(ReasonCode::LedgerUnaligned);
        }
        // History only matters once there are two anchors to connect.
        if coverage.source_latest_ledger.is_none_or(|l| l < o.ledger) {
            reasons.insert(ReasonCode::SourceBehind);
        }
        if !coverage.complete
            || !coverage.gaps.is_empty()
            || coverage
                .source_oldest_ledger
                .is_none_or(|l| l > b.ledger.saturating_add(1))
        {
            reasons.insert(ReasonCode::HistoryGap);
        }
    }

    // The running balance is only stated up to the first missing ledger.
    let trusted_until = match (baseline, coverage.gaps.iter().map(|g| g.from).min()) {
        (None, _) => 0,
        (Some(_), Some(first_gap)) => first_gap.saturating_sub(1),
        (Some(_), None) if reasons.is_empty() => coverage.to_ledger,
        (Some(b), None) => b.ledger,
    };

    let mut counts = EventCounts::default();
    let mut movements = Vec::new();
    let mut balance = baseline.map(|b| parse_raw(&b.balance_raw)).transpose()?;
    let mut indexed_at: BTreeMap<u32, i128> = BTreeMap::new();
    if let (Some(b), Some(start)) = (baseline, balance) {
        indexed_at.insert(b.ledger, start);
    }

    for event in select(input, &mut counts)? {
        let effect = match normalize(event) {
            Normalized::Effect(effect) => effect,
            Normalized::NoBalanceEffect => {
                counts.no_balance_effect += 1;
                continue;
            }
            Normalized::Unrecognized { addresses } => {
                counts.unrecognized += 1;
                if addresses.contains(&input.holder) {
                    reasons.insert(ReasonCode::FormatUnknown);
                }
                continue;
            }
            Normalized::Malformed { .. } => {
                counts.unrecognized += 1;
                reasons.insert(ReasonCode::FormatUnknown);
                continue;
            }
        };
        let sends = effect.from.as_ref() == Some(&input.holder);
        let receives = effect.to.as_ref() == Some(&input.holder);
        let net = match (sends, receives) {
            (false, false) => {
                counts.other_holders += 1;
                continue;
            }
            (true, true) => 0,
            (true, false) => -effect.amount,
            (false, true) => effect.amount,
        };
        let trusted =
            event.ledger <= trusted_until && !reasons.contains(&ReasonCode::FormatUnknown);
        let before = balance.filter(|_| trusted);
        let after = match before {
            Some(value) => Some(value.checked_add(net).ok_or_else(overflow)?),
            None => None,
        };
        if let Some(value) = after {
            balance = Some(value);
            indexed_at.insert(event.ledger, value);
        }
        counts.applied += 1;
        movements.push(Movement {
            event_id: event.event_id.clone(),
            ledger: event.ledger,
            tx_hash: event.tx_hash.clone(),
            event_index: event.event_index,
            kind: effect.kind,
            from: effect.from,
            to: effect.to,
            muxed_id: effect.muxed_id.map(|id| id.to_string()),
            amount_raw: effect.amount.to_string(),
            net_raw: net.to_string(),
            before_raw: before.map(|v| v.to_string()),
            after_raw: after.map(|v| v.to_string()),
        });
    }

    // Contract readings by ledger. The closing observation wins a tie.
    let mut observed_at: BTreeMap<u32, i128> = BTreeMap::new();
    for o in input
        .checkpoints
        .iter()
        .filter(|c| c.ledger > coverage.from_ledger && c.ledger <= coverage.to_ledger)
        .chain(baseline)
        .chain(observation)
    {
        observed_at.insert(o.ledger, parse_raw(&o.balance_raw)?);
    }
    let indexed_for = |ledger: u32| {
        (ledger <= trusted_until || baseline.is_some_and(|b| b.ledger == ledger))
            .then(|| indexed_at.range(..=ledger).next_back().map(|(_, v)| *v))
            .flatten()
    };

    let ledgers: BTreeSet<u32> = observed_at
        .keys()
        .copied()
        .chain(movements.iter().map(|m| m.ledger))
        .collect();
    let series = ledgers
        .iter()
        .map(|&ledger| SeriesPoint {
            ledger,
            indexed_raw: indexed_for(ledger).map(|v| v.to_string()),
            contract_raw: observed_at.get(&ledger).map(|v| v.to_string()),
        })
        .collect();

    let conclusive = reasons.is_empty();
    let mut divergence = None;
    let (mut indexed_raw, mut delta_raw) = (None, None);
    let mut status = Status::Inconclusive;
    if let (true, Some(indexed), Some(o)) = (conclusive, balance, observation) {
        let delta = parse_raw(&o.balance_raw)?
            .checked_sub(indexed)
            .ok_or_else(overflow)?;
        let mut last_match = coverage.from_ledger;
        for (&ledger, &seen) in observed_at.range(coverage.from_ledger + 1..) {
            let expected = indexed_for(ledger).unwrap_or(indexed);
            let gap = seen.checked_sub(expected).ok_or_else(overflow)?;
            if gap != 0 {
                divergence = Some(Divergence {
                    last_match_ledger: last_match,
                    first_diff_ledger: ledger,
                    delta_raw: gap.to_string(),
                    exact: ledger == last_match + 1,
                });
                break;
            }
            last_match = ledger;
        }
        status = if delta == 0 {
            Status::Match
        } else {
            reasons.insert(ReasonCode::DeltaNonzero);
            Status::Mismatch
        };
        indexed_raw = Some(indexed.to_string());
        delta_raw = Some(delta.to_string());
    }

    let mut code_hashes: Vec<String> = Vec::new();
    for hash in baseline
        .into_iter()
        .chain(&input.checkpoints)
        .chain(observation)
        .filter_map(|o| o.code_hash.clone())
    {
        if code_hashes.last() != Some(&hash) {
            code_hashes.push(hash);
        }
    }

    let mut report = Report {
        schema_version: SCHEMA_VERSION.into(),
        rule_version: RULE_VERSION.into(),
        report_id: input.report_id.clone(),
        created_at: input.created_at.clone(),
        network: input.network.clone(),
        token_id: input.token_id.clone(),
        token_label: input.token_label.clone(),
        holder: input.holder.clone(),
        source: input.source.clone(),
        status,
        reason_codes: reasons.into_iter().collect(),
        from_ledger: baseline.map(|b| b.ledger),
        to_ledger: observation.map(|o| o.ledger),
        decimals: observation.or(baseline).map(|o| o.decimals),
        baseline_raw: baseline.map(|b| b.balance_raw.clone()),
        indexed_raw,
        contract_raw: observation.map(|o| o.balance_raw.clone()),
        delta_raw,
        divergence,
        code_hashes,
        coverage: coverage.clone(),
        counts,
        movements,
        series,
        scenario: input.scenario.clone(),
        report_digest: String::new(),
    };
    report.report_digest = digest(&report)?;
    Ok(report)
}
