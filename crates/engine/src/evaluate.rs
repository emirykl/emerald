//! The reconciliation itself: `index = B0 + received + minted - sent - burned
//! - clawed back`, compared with the contract's own reading at L1.

use crate::model::*;
use crate::normalize::{normalize, Effect, Normalized};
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

/// Why the two anchors, or the history between them, cannot be compared.
fn preconditions(input: &EvaluationInput) -> Result<BTreeSet<ReasonCode>> {
    let coverage = &input.coverage;
    let baseline = input.baseline.as_ref();
    let observation = input.observation.as_ref();
    let mut reasons = BTreeSet::new();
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
    // History only matters once there are two anchors to connect.
    if let (Some(b), Some(o)) = (baseline, observation) {
        if o.ledger <= b.ledger
            || coverage.from_ledger != b.ledger
            || coverage.to_ledger != o.ledger
            || o.decimals != b.decimals
        {
            reasons.insert(ReasonCode::LedgerUnaligned);
        }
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
    Ok(reasons)
}

/// The balance derived from events, and how far it can be trusted.
struct Index {
    baseline_ledger: Option<u32>,
    trusted_until: u32,
    balance: Option<i128>,
    by_ledger: BTreeMap<u32, i128>,
    movements: Vec<Movement>,
    counts: EventCounts,
}

impl Index {
    fn new(input: &EvaluationInput, reasons: &BTreeSet<ReasonCode>) -> Result<Self> {
        let coverage = &input.coverage;
        let baseline = input.baseline.as_ref();
        let balance = baseline.map(|b| parse_raw(&b.balance_raw)).transpose()?;
        // The running balance is only stated up to the first missing ledger.
        let trusted_until = match (baseline, coverage.gaps.iter().map(|g| g.from).min()) {
            (None, _) => 0,
            (Some(_), Some(first_gap)) => first_gap.saturating_sub(1),
            (Some(_), None) if reasons.is_empty() => coverage.to_ledger,
            (Some(b), None) => b.ledger,
        };
        Ok(Self {
            baseline_ledger: baseline.map(|b| b.ledger),
            trusted_until,
            balance,
            by_ledger: baseline
                .map(|b| b.ledger)
                .zip(balance)
                .into_iter()
                .collect(),
            movements: Vec::new(),
            counts: EventCounts::default(),
        })
    }

    /// Applies every event in range. One that cannot be interpreted adds
    /// `FORMAT_UNKNOWN`, and no balance is stated from there on.
    fn apply(&mut self, input: &EvaluationInput, reasons: &mut BTreeSet<ReasonCode>) -> Result<()> {
        for event in select(input, &mut self.counts)? {
            match normalize(event) {
                Normalized::Effect(effect) => {
                    let trusted = event.ledger <= self.trusted_until
                        && !reasons.contains(&ReasonCode::FormatUnknown);
                    self.apply_effect(event, effect, &input.holder, trusted)?;
                }
                Normalized::NoBalanceEffect => self.counts.no_balance_effect += 1,
                Normalized::Unrecognized { addresses } => {
                    self.counts.unrecognized += 1;
                    if addresses.contains(&input.holder) {
                        reasons.insert(ReasonCode::FormatUnknown);
                    }
                }
                Normalized::Malformed { .. } => {
                    self.counts.unrecognized += 1;
                    reasons.insert(ReasonCode::FormatUnknown);
                }
            }
        }
        Ok(())
    }

    fn apply_effect(
        &mut self,
        event: &RawEvent,
        effect: Effect,
        holder: &String,
        trusted: bool,
    ) -> Result<()> {
        let sends = effect.from.as_ref() == Some(holder);
        let receives = effect.to.as_ref() == Some(holder);
        let net = match (sends, receives) {
            (false, false) => {
                self.counts.other_holders += 1;
                return Ok(());
            }
            (true, true) => 0,
            (true, false) => -effect.amount,
            (false, true) => effect.amount,
        };
        let before = self.balance.filter(|_| trusted);
        let after = before
            .map(|value| value.checked_add(net).ok_or_else(overflow))
            .transpose()?;
        if let Some(value) = after {
            self.balance = Some(value);
            self.by_ledger.insert(event.ledger, value);
        }
        self.counts.applied += 1;
        self.movements.push(Movement {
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
        Ok(())
    }

    /// The derived balance at the close of a ledger, or None when unknown.
    fn at(&self, ledger: u32) -> Option<i128> {
        if ledger > self.trusted_until && self.baseline_ledger != Some(ledger) {
            return None;
        }
        self.by_ledger
            .range(..=ledger)
            .next_back()
            .map(|(_, value)| *value)
    }
}

/// Contract readings by ledger. The closing observation wins a tie.
fn contract_readings(input: &EvaluationInput) -> Result<BTreeMap<u32, i128>> {
    let coverage = &input.coverage;
    input
        .checkpoints
        .iter()
        .filter(|c| c.ledger > coverage.from_ledger && c.ledger <= coverage.to_ledger)
        .chain(&input.baseline)
        .chain(&input.observation)
        .map(|o| Ok((o.ledger, parse_raw(&o.balance_raw)?)))
        .collect()
}

fn series(index: &Index, readings: &BTreeMap<u32, i128>) -> Vec<SeriesPoint> {
    let ledgers: BTreeSet<u32> = readings
        .keys()
        .copied()
        .chain(index.movements.iter().map(|m| m.ledger))
        .collect();
    ledgers
        .into_iter()
        .map(|ledger| SeriesPoint {
            ledger,
            indexed_raw: index.at(ledger).map(|v| v.to_string()),
            contract_raw: readings.get(&ledger).map(|v| v.to_string()),
        })
        .collect()
}

/// The first reading after the baseline that differs from the index.
fn first_divergence(
    from_ledger: u32,
    index: &Index,
    closing: i128,
    readings: &BTreeMap<u32, i128>,
) -> Result<Option<Divergence>> {
    let mut last_match = from_ledger;
    for (&ledger, &seen) in readings.range(from_ledger + 1..) {
        let expected = index.at(ledger).unwrap_or(closing);
        let gap = seen.checked_sub(expected).ok_or_else(overflow)?;
        if gap != 0 {
            return Ok(Some(Divergence {
                last_match_ledger: last_match,
                first_diff_ledger: ledger,
                delta_raw: gap.to_string(),
                exact: ledger == last_match + 1,
            }));
        }
        last_match = ledger;
    }
    Ok(None)
}

/// Contract code seen in the range, in order, without consecutive repeats.
fn code_hashes(input: &EvaluationInput) -> Vec<String> {
    let mut hashes: Vec<String> = input
        .baseline
        .iter()
        .chain(&input.checkpoints)
        .chain(&input.observation)
        .filter_map(|o| o.code_hash.clone())
        .collect();
    hashes.dedup();
    hashes
}

pub fn evaluate(input: &EvaluationInput) -> Result<Report> {
    check_versions(&input.schema_version, &input.rule_version)?;
    let mut reasons = preconditions(input)?;
    let mut index = Index::new(input, &reasons)?;
    index.apply(input, &mut reasons)?;
    let readings = contract_readings(input)?;
    let series = series(&index, &readings);

    let baseline = input.baseline.as_ref();
    let observation = input.observation.as_ref();
    let mut status = Status::Inconclusive;
    let (mut indexed_raw, mut delta_raw, mut divergence) = (None, None, None);
    // Any reason at this point means the evidence cannot support a result.
    if let (true, Some(indexed), Some(o)) = (reasons.is_empty(), index.balance, observation) {
        let delta = parse_raw(&o.balance_raw)?
            .checked_sub(indexed)
            .ok_or_else(overflow)?;
        divergence = first_divergence(input.coverage.from_ledger, &index, indexed, &readings)?;
        status = if delta == 0 {
            Status::Match
        } else {
            reasons.insert(ReasonCode::DeltaNonzero);
            Status::Mismatch
        };
        indexed_raw = Some(indexed.to_string());
        delta_raw = Some(delta.to_string());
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
        code_hashes: code_hashes(input),
        coverage: input.coverage.clone(),
        counts: index.counts,
        movements: index.movements,
        series,
        scenario: input.scenario.clone(),
        report_digest: String::new(),
    };
    report.report_digest = digest(&report)?;
    Ok(report)
}
