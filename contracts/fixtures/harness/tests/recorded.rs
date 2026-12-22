//! T01-T04: contracts, committed bundles and generated tests must agree.

use emerald_engine::bundle::replay;
use emerald_engine::model::{Report, Status};
use emerald_engine::template;
use std::path::{Path, PathBuf};

fn fixture(id: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../../fixtures")
        .join(id)
}

fn report(id: &str) -> Report {
    replay(&fixture(id)).unwrap()
}

/// `(ledger, index, contract)` for each point of the series.
fn series(report: &Report) -> Vec<(u32, Option<&str>, Option<&str>)> {
    report
        .series
        .iter()
        .map(|p| {
            (
                p.ledger,
                p.indexed_raw.as_deref(),
                p.contract_raw.as_deref(),
            )
        })
        .collect()
}

#[test]
fn committed_bundles_match_a_fresh_contract_run() {
    for (id, bundle) in fixture_harness::all() {
        for file in &bundle.files {
            let saved = std::fs::read_to_string(fixture(id).join(&file.name)).unwrap();
            assert!(saved == file.content, "{id}/{} is stale", file.name);
        }
    }
}

#[test]
fn t01_t02_silent_accrual_diverges_by_150() {
    let report = report("silent-accrual");
    assert_eq!(report.status, Status::Mismatch);
    assert_eq!(
        series(&report),
        [
            (10_001, Some("1000"), Some("1000")),
            (10_002, Some("800"), Some("800")),
            (10_003, Some("800"), Some("950")),
            (10_004, Some("700"), Some("850")),
        ]
    );
    assert_eq!(report.delta_raw.as_deref(), Some("150"));
    let divergence = report.divergence.unwrap();
    assert_eq!(divergence.last_match_ledger, 10_002);
    assert_eq!(divergence.first_diff_ledger, 10_003);
    assert!(divergence.exact);
    // The baseline mint is outside (L0, L1].
    assert_eq!(report.counts.outside_range, 1);
}

#[test]
fn t03_compliant_release_matches_on_the_same_inputs() {
    let (before, after) = (report("silent-accrual"), report("compliant-accrual"));
    assert_eq!(after.status, Status::Match);
    assert_eq!(after.indexed_raw.as_deref(), Some("850"));
    assert_eq!(after.contract_raw.as_deref(), Some("850"));
    assert_eq!(
        before.scenario.unwrap().inputs_digest,
        after.scenario.unwrap().inputs_digest
    );
    assert_ne!(before.code_hashes, after.code_hashes);
}

#[test]
fn t04_missing_page_is_inconclusive() {
    let report = report("missing-history");
    assert_eq!(report.status, Status::Inconclusive);
    assert_eq!(report.delta_raw, None);
    assert_eq!(report.indexed_raw, None);
    // The balance is still stated before the gap and never after it.
    assert_eq!(report.series[1].indexed_raw.as_deref(), Some("800"));
    assert_eq!(report.series[3].indexed_raw, None);
}

#[test]
fn committed_generated_test_is_current() {
    let generated = template::render(&report("compliant-accrual")).unwrap();
    let saved = include_str!("generated_compliant_accrual.rs");
    assert_eq!(generated.trim_end(), saved.trim_end());
}
