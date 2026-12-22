//! `emerald` command line. Exit codes: 0 match, 1 mismatch, 2 inconclusive,
//! 3 any technical failure, including wrong arguments.

use clap::{Parser, Subcommand};
use emerald_engine::model::{EvaluationInput, RawEvent, Report, Status};
use emerald_engine::{bundle, normalize, template, EngineError, Result};
use serde::{de::DeserializeOwned, Serialize};
use std::io::{Read, Write};
use std::path::PathBuf;
use std::process::ExitCode;

const FAILURE: u8 = 3;
const MAX_STDIN: u64 = 64 * 1024 * 1024;

#[derive(Parser)]
#[command(name = "emerald", version, about = "Offline balance reconciliation")]
struct Cli {
    #[command(subcommand)]
    command: Command,
}

#[derive(Subcommand)]
enum Command {
    /// Verify a bundle and recompute its result without network access
    Replay {
        /// Bundle directory, or the report.json inside it
        path: PathBuf,
        /// Print the recomputed report as JSON
        #[arg(long)]
        json: bool,
    },
    /// Print a Rust regression test for a recognized scenario
    Template {
        /// Bundle directory, or the report.json inside it
        path: PathBuf,
    },
    /// Read an evaluation input from stdin, write the bundle to stdout
    Evaluate,
    /// Read a JSON array of raw events from stdin, write normalized records
    Normalize,
}

fn stdin<T: DeserializeOwned>() -> Result<T> {
    let mut text = String::new();
    std::io::stdin()
        .take(MAX_STDIN)
        .read_to_string(&mut text)
        .map_err(|e| EngineError::new("INVALID_INPUT", e.to_string()))?;
    serde_json::from_str(&text).map_err(|e| EngineError::new("INVALID_INPUT", e.to_string()))
}

fn emit(text: &str) -> Result<()> {
    writeln!(std::io::stdout(), "{text}").map_err(|e| EngineError::new("OUTPUT", e.to_string()))
}

fn emit_json<T: Serialize>(value: &T) -> Result<()> {
    emit(
        &serde_json::to_string(value)
            .map_err(|e| EngineError::new("SERIALIZATION", e.to_string()))?,
    )
}

fn label<T: Serialize>(value: &T) -> String {
    serde_json::to_string(value)
        .unwrap_or_default()
        .replace('"', "")
}

fn summary(report: &Report) -> String {
    let show = |v: &Option<String>| v.clone().unwrap_or_else(|| "unknown".into());
    let mut out = format!(
        "{}\n  index     {}\n  contract  {}\n  delta     {}",
        label(&report.status),
        show(&report.indexed_raw),
        show(&report.contract_raw),
        show(&report.delta_raw),
    );
    if let (Some(from), Some(to)) = (report.from_ledger, report.to_ledger) {
        out += &format!("\n  ledgers   ({from}, {to}]");
    }
    if let Some(d) = &report.divergence {
        out += &format!(
            "\n  first difference after ledger {}, by ledger {}",
            d.last_match_ledger, d.first_diff_ledger
        );
    }
    if !report.reason_codes.is_empty() {
        let codes: Vec<String> = report.reason_codes.iter().map(label).collect();
        out += &format!("\n  reasons   {}", codes.join(", "));
    }
    out
}

fn run(cli: Cli) -> Result<u8> {
    match cli.command {
        Command::Replay { path, json } => {
            let report = bundle::replay(&path)?;
            if json {
                emit_json(&report)?;
            } else {
                emit(&summary(&report))?;
            }
            Ok(match report.status {
                Status::Match => 0,
                Status::Mismatch => 1,
                Status::Inconclusive => 2,
            })
        }
        Command::Template { path } => {
            emit(template::render(&bundle::replay(&path)?)?.trim_end())?;
            Ok(0)
        }
        Command::Evaluate => {
            emit_json(&bundle::pack(&stdin::<EvaluationInput>()?)?)?;
            Ok(0)
        }
        Command::Normalize => {
            let events: Vec<RawEvent> = stdin()?;
            emit_json(&events.iter().map(normalize::record).collect::<Vec<_>>())?;
            Ok(0)
        }
    }
}

fn main() -> ExitCode {
    let cli = match Cli::try_parse() {
        Ok(cli) => cli,
        Err(error) => {
            let _ = error.print();
            // clap exits with 2 by default, which would read as INCONCLUSIVE.
            return ExitCode::from(if error.use_stderr() { FAILURE } else { 0 });
        }
    };
    match run(cli) {
        Ok(code) => ExitCode::from(code),
        Err(error) => {
            eprintln!("error {error}");
            ExitCode::from(FAILURE)
        }
    }
}
