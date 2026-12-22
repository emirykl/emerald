//! T05 accounting limits, range boundaries and inconclusive states.

use emerald_engine::evaluate::evaluate;
use emerald_engine::model::*;
use emerald_engine::normalize::{normalize, Normalized};
use emerald_engine::{RULE_VERSION, SCHEMA_VERSION};
use proptest::prelude::*;
use stellar_xdr::{
    ContractId, Hash, Int128Parts, Limits, MuxedEd25519Account, PublicKey, ScAddress, ScMap,
    ScMapEntry, ScSymbol, ScVal, Uint256, WriteXdr,
};

const L0: u32 = 100;
const L1: u32 = 110;

fn account(n: u8) -> ScAddress {
    ScAddress::Account(stellar_xdr::AccountId(PublicKey::PublicKeyTypeEd25519(
        Uint256([n; 32]),
    )))
}
fn token() -> String {
    ScAddress::Contract(ContractId(Hash([9; 32]))).to_string()
}
fn symbol(name: &str) -> ScVal {
    ScVal::Symbol(ScSymbol(name.try_into().unwrap()))
}
fn int(value: i128) -> ScVal {
    ScVal::I128(Int128Parts {
        hi: (value >> 64) as i64,
        lo: value as u64,
    })
}
fn map(entries: &[(&str, ScVal)]) -> ScVal {
    let entries: Vec<ScMapEntry> = entries
        .iter()
        .map(|(key, val)| ScMapEntry {
            key: symbol(key),
            val: val.clone(),
        })
        .collect();
    ScVal::Map(Some(ScMap(entries.try_into().unwrap())))
}

fn event(ledger: u32, index: u32, topics: &[ScVal], value: ScVal) -> RawEvent {
    let xdr = |v: &ScVal| v.to_xdr_base64(Limits::none()).unwrap();
    RawEvent {
        event_id: format!("{:019}-{index:010}", (u64::from(ledger) << 32) | 4096),
        ledger,
        tx_hash: format!("{ledger:064}"),
        event_index: index,
        contract_id: token(),
        successful: true,
        topics_xdr: topics.iter().map(xdr).collect(),
        value_xdr: xdr(&value),
    }
}
fn transfer(ledger: u32, index: u32, from: u8, to: u8, amount: i128) -> RawEvent {
    let topics = [
        symbol("transfer"),
        ScVal::Address(account(from)),
        ScVal::Address(account(to)),
    ];
    event(ledger, index, &topics, int(amount))
}
fn mint(ledger: u32, index: u32, amount: i128) -> RawEvent {
    let topics = [symbol("mint"), ScVal::Address(account(1))];
    event(ledger, index, &topics, int(amount))
}

fn observation(ledger: u32, balance: i128) -> Observation {
    Observation {
        ledger,
        ledger_hash: None,
        network_id: "net".into(),
        token_id: token(),
        holder: account(1).to_string(),
        balance_raw: balance.to_string(),
        decimals: 7,
        observed_at: "2026-12-22T00:00:00Z".into(),
        source: "test".into(),
        code_hash: None,
    }
}

/// Holder is account 1, starting from 1000.
fn input(closing: i128, events: Vec<RawEvent>) -> EvaluationInput {
    EvaluationInput {
        schema_version: SCHEMA_VERSION.into(),
        rule_version: RULE_VERSION.into(),
        report_id: "r".into(),
        created_at: "2026-12-22T00:00:00Z".into(),
        network: Network {
            id: "net".into(),
            passphrase: "test".into(),
        },
        token_id: token(),
        token_label: None,
        holder: account(1).to_string(),
        source: Source {
            kind: "fixture".into(),
            id: "test".into(),
        },
        baseline: Some(observation(L0, 1000)),
        checkpoints: vec![],
        observation: Some(observation(L1, closing)),
        coverage: Coverage {
            from_ledger: L0,
            to_ledger: L1,
            source_oldest_ledger: Some(L0 + 1),
            source_latest_ledger: Some(L1),
            complete: true,
            gaps: vec![],
            read_errors: vec![],
        },
        events,
        scenario: None,
    }
}

fn assert_inconclusive(input: &EvaluationInput, reason: ReasonCode) {
    let report = evaluate(input).unwrap();
    assert_eq!(report.status, Status::Inconclusive, "{reason:?}");
    assert_eq!(report.reason_codes, [reason]);
    assert_eq!((report.indexed_raw, report.delta_raw), (None, None));
}

#[test]
fn duplicate_event_counts_once_but_two_events_in_one_tx_count_twice() {
    let a = mint(101, 0, 5);
    let b = mint(101, 1, 5);
    let report = evaluate(&input(1010, vec![a.clone(), a, b])).unwrap();
    assert_eq!(report.status, Status::Match);
    assert_eq!((report.counts.applied, report.counts.duplicates), (2, 1));
}

#[test]
fn conflicting_duplicate_is_a_technical_error() {
    let error = evaluate(&input(1005, vec![mint(101, 0, 5), mint(101, 0, 6)])).unwrap_err();
    assert_eq!(error.code, "EVENT_CONFLICT");
}

#[test]
fn self_transfer_has_no_net_effect() {
    let report = evaluate(&input(1000, vec![transfer(101, 0, 1, 1, 400)])).unwrap();
    assert_eq!(report.status, Status::Match);
    assert_eq!(report.movements[0].net_raw, "0");
}

#[test]
fn failed_calls_and_other_contracts_are_ignored() {
    let mut failed = mint(101, 0, 5);
    failed.successful = false;
    let mut foreign = mint(102, 0, 5);
    foreign.contract_id = account(3).to_string();
    let report = evaluate(&input(1000, vec![failed, foreign])).unwrap();
    assert_eq!(report.status, Status::Match);
    assert_eq!(report.counts.failed_transactions, 1);
    assert_eq!(report.counts.other_contract, 1);
}

#[test]
fn amounts_above_the_javascript_safe_range_stay_exact() {
    let big = 9_007_199_254_740_993_i128;
    let report = evaluate(&input(1000 + big, vec![mint(101, 0, big)])).unwrap();
    assert_eq!(report.status, Status::Match);
    assert_eq!(report.contract_raw.as_deref(), Some("9007199254741993"));
    // One unit off is still a difference.
    let report = evaluate(&input(1001 + big, vec![mint(101, 0, big)])).unwrap();
    assert_eq!(report.delta_raw.as_deref(), Some("1"));
}

#[test]
fn overflow_is_an_error_and_not_a_result() {
    let error = evaluate(&input(0, vec![mint(101, 0, i128::MAX)])).unwrap_err();
    assert_eq!(error.code, "ARITHMETIC_OVERFLOW");
}

#[test]
fn range_excludes_l0_and_l1_plus_one_and_includes_l1() {
    let events = vec![mint(L0, 0, 7), mint(L1, 0, 5), mint(L1 + 1, 0, 9)];
    let report = evaluate(&input(1005, events)).unwrap();
    assert_eq!(report.status, Status::Match);
    assert_eq!(report.counts.outside_range, 2);
}

#[test]
fn events_out_of_order_are_rejected() {
    let error = evaluate(&input(1010, vec![mint(105, 0, 5), mint(104, 0, 5)])).unwrap_err();
    assert_eq!(error.code, "EVENT_ORDER");
}

#[test]
fn approve_does_not_move_a_balance() {
    let topics = [
        symbol("approve"),
        ScVal::Address(account(1)),
        ScVal::Address(account(2)),
    ];
    let report = evaluate(&input(1000, vec![event(101, 0, &topics, int(50))])).unwrap();
    assert_eq!(report.status, Status::Match);
    assert_eq!(report.counts.no_balance_effect, 1);
}

#[test]
fn legacy_admin_topics_apply_to_the_affected_party() {
    let admin = ScVal::Address(account(8));
    let holder = ScVal::Address(account(1));
    let asset = ScVal::String(stellar_xdr::ScString("USD:G".try_into().unwrap()));
    let events = vec![
        event(
            101,
            0,
            &[symbol("mint"), admin.clone(), holder.clone(), asset],
            int(50),
        ),
        event(
            102,
            0,
            &[symbol("clawback"), admin, holder.clone()],
            int(20),
        ),
        event(103, 0, &[symbol("burn"), holder], int(30)),
    ];
    assert_eq!(
        evaluate(&input(1000, events)).unwrap().status,
        Status::Match
    );
}

#[test]
fn muxed_id_is_kept_in_full_and_credits_the_base_account_once() {
    let topics = [
        symbol("transfer"),
        ScVal::Address(account(2)),
        ScVal::Address(account(1)),
    ];
    let value = map(&[("amount", int(25)), ("to_muxed_id", ScVal::U64(u64::MAX))]);
    let report = evaluate(&input(1025, vec![event(101, 0, &topics, value)])).unwrap();
    assert_eq!(report.status, Status::Match);
    let id = report.movements[0].muxed_id.as_deref();
    assert_eq!(id, Some("18446744073709551615"));

    let muxed = ScVal::Address(ScAddress::MuxedAccount(MuxedEd25519Account {
        id: 7,
        ed25519: Uint256([1; 32]),
    }));
    let topics = [symbol("transfer"), ScVal::Address(account(2)), muxed];
    let report = evaluate(&input(1025, vec![event(101, 0, &topics, int(25))])).unwrap();
    assert_eq!(report.status, Status::Match);
    assert_eq!(report.movements[0].muxed_id.as_deref(), Some("7"));
}

#[test]
fn unreadable_payloads_are_never_skipped() {
    let holder = ScVal::Address(account(1));
    let bad = [
        event(101, 0, &[symbol("mint"), holder.clone()], ScVal::U32(5)),
        event(101, 0, &[symbol("mint"), holder.clone()], int(-5)),
        event(101, 0, &[symbol("transfer"), holder.clone()], int(5)),
        event(
            101,
            0,
            &[symbol("mint"), holder.clone()],
            map(&[("sum", int(5))]),
        ),
        event(101, 0, &[symbol("rebase"), holder], int(5)),
    ];
    for event in bad {
        assert_inconclusive(&input(1000, vec![event]), ReasonCode::FormatUnknown);
    }
    let mut broken = mint(101, 0, 5);
    broken.value_xdr = "not base64".into();
    assert!(matches!(normalize(&broken), Normalized::Malformed { .. }));
    assert_inconclusive(&input(1000, vec![broken]), ReasonCode::FormatUnknown);
}

#[test]
fn unknown_event_about_someone_else_is_counted_only() {
    let topics = [symbol("rebase"), ScVal::Address(account(5))];
    let report = evaluate(&input(1000, vec![event(101, 0, &topics, int(5))])).unwrap();
    assert_eq!(report.status, Status::Match);
    assert_eq!(report.counts.unrecognized, 1);
}

#[test]
fn every_missing_precondition_has_its_own_reason() {
    let base = input(1000, vec![]);

    let mut case = base.clone();
    case.baseline = None;
    assert_inconclusive(&case, ReasonCode::BaselineMissing);

    let mut case = base.clone();
    case.observation = None;
    assert_inconclusive(&case, ReasonCode::BalanceUnreadable);

    let mut case = base.clone();
    case.coverage.to_ledger = L1 - 1;
    assert_inconclusive(&case, ReasonCode::LedgerUnaligned);

    let mut case = base.clone();
    case.coverage.source_latest_ledger = Some(L1 - 1);
    assert_inconclusive(&case, ReasonCode::SourceBehind);

    let mut case = base.clone();
    case.coverage.source_oldest_ledger = Some(L0 + 2);
    assert_inconclusive(&case, ReasonCode::HistoryGap);

    let mut case = base.clone();
    case.coverage.gaps = vec![LedgerRange { from: 105, to: 106 }];
    assert_inconclusive(&case, ReasonCode::HistoryGap);

    let mut case = base.clone();
    case.coverage.complete = false;
    assert_inconclusive(&case, ReasonCode::HistoryGap);

    let mut case = base;
    case.observation.as_mut().unwrap().network_id = "other".into();
    assert_inconclusive(&case, ReasonCode::NetworkMismatch);
}

#[test]
fn a_gap_hides_a_difference_instead_of_reporting_it() {
    let mut case = input(1234, vec![]);
    case.coverage.complete = false;
    assert_inconclusive(&case, ReasonCode::HistoryGap);
}

#[test]
fn divergence_is_a_range_without_consecutive_observations() {
    let divergence = evaluate(&input(1150, vec![])).unwrap().divergence.unwrap();
    assert_eq!(
        (divergence.last_match_ledger, divergence.first_diff_ledger),
        (L0, L1)
    );
    assert!(!divergence.exact);
}

#[test]
fn amounts_must_be_canonical() {
    for bad in ["", "-", "-0", "+1", "01", "1.0", " 1", "1e3", "1_000"] {
        assert!(parse_raw(bad).is_err(), "{bad:?}");
    }
    assert_eq!(parse_raw(&i128::MIN.to_string()).unwrap(), i128::MIN);
}

proptest! {
    /// Any event-backed history matches, and any hidden amount is reported
    /// exactly, whatever the split into events.
    #[test]
    fn delta_equals_the_unrecorded_amount(
        moves in prop::collection::vec((0u8..4, 0i128..1_000_000_000_000_000_000), 0..40),
        hidden in -1_000_000i128..1_000_000,
    ) {
        let mut balance = 1000i128;
        let mut events = Vec::new();
        for (index, (kind, amount)) in (0u32..).zip(&moves) {
            let ledger = L0 + 1 + index / 4;
            events.push(match kind {
                0 => { balance += amount; mint(ledger, index, *amount) }
                1 => { balance -= amount; transfer(ledger, index, 1, 2, *amount) }
                2 => { balance += amount; transfer(ledger, index, 2, 1, *amount) }
                _ => transfer(ledger, index, 1, 1, *amount),
            });
        }
        let report = evaluate(&input(balance + hidden, events)).unwrap();
        prop_assert_eq!(report.delta_raw, Some(hidden.to_string()));
        prop_assert_eq!(report.status == Status::Match, hidden == 0);
    }
}
