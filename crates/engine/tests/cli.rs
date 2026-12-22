//! Exit code contract and tamper detection, using the committed bundles.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Output};

const FILES: [&str; 4] = [
    "report.json",
    "manifest.json",
    "observations.json",
    "events.ndjson",
];

fn fixture(id: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../fixtures")
        .join(id)
}

fn emerald(args: &[&str]) -> Output {
    Command::new(env!("CARGO_BIN_EXE_emerald"))
        .args(args)
        .output()
        .unwrap()
}

fn replay(path: &Path) -> i32 {
    emerald(&["replay", path.to_str().unwrap()])
        .status
        .code()
        .unwrap()
}

/// A private copy of the mismatch bundle for one test.
fn copy(name: &str) -> PathBuf {
    let dir = Path::new(env!("CARGO_TARGET_TMPDIR")).join(name);
    fs::create_dir_all(&dir).unwrap();
    for file in FILES {
        fs::copy(fixture("silent-accrual").join(file), dir.join(file)).unwrap();
    }
    dir
}

#[test]
fn exit_codes_follow_the_result() {
    assert_eq!(replay(&fixture("standard").join("report.json")), 0);
    assert_eq!(replay(&fixture("compliant-accrual")), 0);
    assert_eq!(replay(&fixture("silent-accrual").join("report.json")), 1);
    assert_eq!(replay(&fixture("missing-history")), 2);
}

#[test]
fn technical_failures_exit_3() {
    assert_eq!(replay(Path::new("does-not-exist")), 3);
    assert_eq!(emerald(&["replay"]).status.code(), Some(3));
    assert_eq!(emerald(&["unknown"]).status.code(), Some(3));
    assert_eq!(emerald(&["--help"]).status.code(), Some(0));
}

#[test]
fn any_modified_file_is_refused() {
    for file in FILES {
        let dir = copy(&format!("modified-{file}"));
        let path = dir.join(file);
        let text = fs::read_to_string(&path).unwrap();
        let changed = text.replacen("10004", "10005", 1);
        assert_ne!(text, changed);
        fs::write(&path, changed).unwrap();
        assert_eq!(replay(&dir), 3, "{file}");
    }
}

#[test]
fn a_rehashed_but_false_report_is_refused() {
    use emerald_engine::evaluate::sha256_hex;
    let dir = copy("rehashed");
    let old = fs::read_to_string(dir.join("report.json")).unwrap();
    let new = old.replace("\"MISMATCH\"", "\"MATCH\"");
    let manifest = fs::read_to_string(dir.join("manifest.json")).unwrap();
    let (before, after) = (sha256_hex(old.as_bytes()), sha256_hex(new.as_bytes()));
    fs::write(dir.join("report.json"), &new).unwrap();
    fs::write(dir.join("manifest.json"), manifest.replace(&before, &after)).unwrap();
    let output = emerald(&["replay", dir.to_str().unwrap()]);
    assert_eq!(output.status.code(), Some(3));
    assert!(String::from_utf8_lossy(&output.stderr).contains("REPORT_MISMATCH"));
}

#[test]
fn an_incompatible_major_schema_is_refused() {
    let dir = copy("schema");
    let path = dir.join("manifest.json");
    let text = fs::read_to_string(&path).unwrap();
    let changed = text.replacen(
        "\"schemaVersion\": \"1.0\"",
        "\"schemaVersion\": \"2.0\"",
        1,
    );
    assert_ne!(text, changed);
    fs::write(&path, changed).unwrap();
    assert_eq!(replay(&dir), 3);
}
