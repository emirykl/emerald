//! JSON contract. Mirrors `schema/emerald.schema.json`.
//! Amounts and muxed ids travel as decimal strings, never as JSON numbers.

use crate::{EngineError, Result};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum Status {
    Match,
    Mismatch,
    Inconclusive,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ReasonCode {
    BaselineMissing,
    BalanceUnreadable,
    NetworkMismatch,
    LedgerUnaligned,
    SourceBehind,
    HistoryGap,
    FormatUnknown,
    DeltaNonzero,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Network {
    pub id: String,
    pub passphrase: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Source {
    /// `rpc` for a live network, `fixture` for recorded synthetic data.
    pub kind: String,
    pub id: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Observation {
    pub ledger: u32,
    pub ledger_hash: Option<String>,
    pub network_id: String,
    pub token_id: String,
    pub holder: String,
    pub balance_raw: String,
    pub decimals: u32,
    pub observed_at: String,
    pub source: String,
    pub code_hash: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LedgerRange {
    pub from: u32,
    pub to: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ReadError {
    pub code: String,
    pub detail: String,
}

/// What the event source is known to have covered. `from_ledger` is exclusive,
/// `to_ledger` is inclusive.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Coverage {
    pub from_ledger: u32,
    pub to_ledger: u32,
    pub source_oldest_ledger: Option<u32>,
    pub source_latest_ledger: Option<u32>,
    pub complete: bool,
    pub gaps: Vec<LedgerRange>,
    pub read_errors: Vec<ReadError>,
}

/// One contract event exactly as the source returned it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RawEvent {
    pub event_id: String,
    pub ledger: u32,
    pub tx_hash: String,
    pub event_index: u32,
    pub contract_id: String,
    pub successful: bool,
    pub topics_xdr: Vec<String>,
    pub value_xdr: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ScenarioAction {
    pub ledger: u32,
    pub action: String,
    pub amount_raw: String,
}

/// Present only for known scenarios. It is what allows a test to be generated
/// and two releases to be compared.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Scenario {
    pub id: String,
    pub contract: String,
    pub synthetic: bool,
    pub inputs_digest: String,
    pub expected_status: Status,
    pub actions: Vec<ScenarioAction>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct EvaluationInput {
    pub schema_version: String,
    pub rule_version: String,
    pub report_id: String,
    pub created_at: String,
    pub network: Network,
    pub token_id: String,
    pub token_label: Option<String>,
    pub holder: String,
    pub source: Source,
    pub baseline: Option<Observation>,
    pub checkpoints: Vec<Observation>,
    pub observation: Option<Observation>,
    pub coverage: Coverage,
    pub events: Vec<RawEvent>,
    pub scenario: Option<Scenario>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Transfer,
    Mint,
    Burn,
    Clawback,
}

/// An event that touches the inspected holder, with its effect applied.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Movement {
    pub event_id: String,
    pub ledger: u32,
    pub tx_hash: String,
    pub event_index: u32,
    pub kind: Kind,
    pub from: Option<String>,
    pub to: Option<String>,
    pub muxed_id: Option<String>,
    pub amount_raw: String,
    pub net_raw: String,
    pub before_raw: Option<String>,
    pub after_raw: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SeriesPoint {
    pub ledger: u32,
    pub indexed_raw: Option<String>,
    pub contract_raw: Option<String>,
}

/// `exact` is true only when consecutive ledgers were observed. Otherwise the
/// difference appeared somewhere inside the range.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Divergence {
    pub last_match_ledger: u32,
    pub first_diff_ledger: u32,
    pub delta_raw: String,
    pub exact: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct EventCounts {
    pub applied: u32,
    pub duplicates: u32,
    pub outside_range: u32,
    pub other_contract: u32,
    pub failed_transactions: u32,
    pub other_holders: u32,
    pub no_balance_effect: u32,
    pub unrecognized: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Report {
    pub schema_version: String,
    pub rule_version: String,
    pub report_id: String,
    pub created_at: String,
    pub network: Network,
    pub token_id: String,
    pub token_label: Option<String>,
    pub holder: String,
    pub source: Source,
    pub status: Status,
    pub reason_codes: Vec<ReasonCode>,
    pub from_ledger: Option<u32>,
    pub to_ledger: Option<u32>,
    pub decimals: Option<u32>,
    pub baseline_raw: Option<String>,
    pub indexed_raw: Option<String>,
    pub contract_raw: Option<String>,
    pub delta_raw: Option<String>,
    pub divergence: Option<Divergence>,
    pub code_hashes: Vec<String>,
    pub coverage: Coverage,
    pub counts: EventCounts,
    pub movements: Vec<Movement>,
    pub series: Vec<SeriesPoint>,
    pub scenario: Option<Scenario>,
    pub report_digest: String,
}

/// Strict i128: rejects `+1`, `01`, `-0`, blanks and separators.
pub fn parse_raw(value: &str) -> Result<i128> {
    let digits = value.strip_prefix('-').unwrap_or(value);
    let canonical = !digits.is_empty()
        && digits.bytes().all(|b| b.is_ascii_digit())
        && (digits.len() == 1 || !digits.starts_with('0'))
        && value != "-0";
    if !canonical {
        return Err(EngineError::new(
            "INVALID_INPUT",
            format!("{value:?} is not a canonical integer amount"),
        ));
    }
    value.parse().map_err(|_| overflow())
}

pub fn overflow() -> EngineError {
    EngineError::new("ARITHMETIC_OVERFLOW", "amount exceeds the i128 range")
}
