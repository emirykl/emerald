//! Evidence bundles: four files, three of them hashed by the manifest.

use crate::evaluate::{check_versions, evaluate, sha256_hex};
use crate::model::*;
use crate::{EngineError, Result, ENGINE_VERSION};
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use std::path::Path;

pub const REPORT: &str = "report.json";
pub const MANIFEST: &str = "manifest.json";
pub const OBSERVATIONS: &str = "observations.json";
pub const EVENTS: &str = "events.ndjson";
const HASHED: [&str; 3] = [REPORT, OBSERVATIONS, EVENTS];
const MAX_FILE_BYTES: u64 = 10 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FileEntry {
    pub order: u32,
    pub name: String,
    pub sha256: String,
}

/// Holds every evaluation input that is not in the two data files, so a replay
/// never has to take anything from the recorded report.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Manifest {
    pub schema_version: String,
    pub rule_version: String,
    pub engine_version: String,
    pub report_id: String,
    pub created_at: String,
    pub network: Network,
    pub token_id: String,
    pub token_label: Option<String>,
    pub holder: String,
    pub source: Source,
    pub coverage: Coverage,
    pub scenario: Option<Scenario>,
    pub files: Vec<FileEntry>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Observations {
    pub baseline: Option<Observation>,
    pub checkpoints: Vec<Observation>,
    pub observation: Option<Observation>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct BundleFile {
    pub name: String,
    pub content: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Bundle {
    pub report: Report,
    pub files: Vec<BundleFile>,
}

fn pretty<T: Serialize>(value: &T) -> Result<String> {
    serde_json::to_string_pretty(value)
        .map(|text| text + "\n")
        .map_err(|e| EngineError::new("SERIALIZATION", e.to_string()))
}

pub fn pack(input: &EvaluationInput) -> Result<Bundle> {
    let report = evaluate(input)?;
    let mut events = String::new();
    for event in &input.events {
        events += &serde_json::to_string(event)
            .map_err(|e| EngineError::new("SERIALIZATION", e.to_string()))?;
        events.push('\n');
    }
    let contents = [
        pretty(&report)?,
        pretty(&Observations {
            baseline: input.baseline.clone(),
            checkpoints: input.checkpoints.clone(),
            observation: input.observation.clone(),
        })?,
        events,
    ];
    let mut files: Vec<BundleFile> = HASHED
        .iter()
        .zip(contents)
        .map(|(name, content)| BundleFile {
            name: (*name).into(),
            content,
        })
        .collect();
    let manifest = Manifest {
        schema_version: input.schema_version.clone(),
        rule_version: input.rule_version.clone(),
        engine_version: ENGINE_VERSION.into(),
        report_id: input.report_id.clone(),
        created_at: input.created_at.clone(),
        network: input.network.clone(),
        token_id: input.token_id.clone(),
        token_label: input.token_label.clone(),
        holder: input.holder.clone(),
        source: input.source.clone(),
        coverage: input.coverage.clone(),
        scenario: input.scenario.clone(),
        files: files
            .iter()
            .zip(1..)
            .map(|(file, order)| FileEntry {
                order,
                name: file.name.clone(),
                sha256: sha256_hex(file.content.as_bytes()),
            })
            .collect(),
    };
    files.push(BundleFile {
        name: MANIFEST.into(),
        content: pretty(&manifest)?,
    });
    Ok(Bundle { report, files })
}

fn read(dir: &Path, name: &str) -> Result<String> {
    let path = dir.join(name);
    let fail = |detail: String| EngineError::new("BUNDLE_UNREADABLE", format!("{name}: {detail}"));
    let size = std::fs::metadata(&path)
        .map_err(|e| fail(e.to_string()))?
        .len();
    if size > MAX_FILE_BYTES {
        return Err(fail("larger than 10 MB".into()));
    }
    std::fs::read_to_string(&path).map_err(|e| fail(e.to_string()))
}

fn parse<T: DeserializeOwned>(name: &str, text: &str) -> Result<T> {
    serde_json::from_str(text)
        .map_err(|e| EngineError::new("BUNDLE_INVALID", format!("{name}: {e}")))
}

/// Accepts the bundle directory or the `report.json` inside it. Verifies the
/// hashes, recomputes from the evidence, then compares with the saved report.
pub fn replay(path: &Path) -> Result<Report> {
    let dir = if path.is_dir() {
        path
    } else {
        if path.file_name().and_then(|n| n.to_str()) != Some(REPORT) {
            return Err(EngineError::new(
                "BUNDLE_UNREADABLE",
                "expected a bundle directory or its report.json",
            ));
        }
        path.parent().unwrap_or(Path::new("."))
    };

    let manifest: Manifest = parse(MANIFEST, &read(dir, MANIFEST)?)?;
    check_versions(&manifest.schema_version, &manifest.rule_version)?;
    // Names are compared with a fixed list and never used to build a path.
    let listed: Vec<(u32, &str)> = manifest
        .files
        .iter()
        .map(|f| (f.order, f.name.as_str()))
        .collect();
    if listed != [(1, REPORT), (2, OBSERVATIONS), (3, EVENTS)] {
        return Err(EngineError::new(
            "BUNDLE_INVALID",
            "manifest does not list the expected files in order",
        ));
    }
    let mut texts = Vec::new();
    for entry in &manifest.files {
        let text = read(dir, &entry.name)?;
        if sha256_hex(text.as_bytes()) != entry.sha256 {
            return Err(EngineError::new(
                "BUNDLE_MODIFIED",
                format!("{} does not match its recorded SHA-256", entry.name),
            ));
        }
        texts.push(text);
    }

    let recorded: Report = parse(REPORT, &texts[0])?;
    let observations: Observations = parse(OBSERVATIONS, &texts[1])?;
    let events = texts[2]
        .lines()
        .filter(|line| !line.trim().is_empty())
        .map(|line| parse(EVENTS, line))
        .collect::<Result<Vec<RawEvent>>>()?;
    let computed = evaluate(&EvaluationInput {
        schema_version: manifest.schema_version,
        rule_version: manifest.rule_version,
        report_id: manifest.report_id,
        created_at: manifest.created_at,
        network: manifest.network,
        token_id: manifest.token_id,
        token_label: manifest.token_label,
        holder: manifest.holder,
        source: manifest.source,
        baseline: observations.baseline,
        checkpoints: observations.checkpoints,
        observation: observations.observation,
        coverage: manifest.coverage,
        events,
        scenario: manifest.scenario,
    })?;
    if computed != recorded {
        return Err(EngineError::new(
            "REPORT_MISMATCH",
            format!(
                "recomputed {:?} (digest {}) but the saved report says {:?} (digest {})",
                computed.status, computed.report_digest, recorded.status, recorded.report_digest
            ),
        ));
    }
    Ok(computed)
}
