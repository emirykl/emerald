//! Emerald reconciliation engine.
//!
//! Everything here is pure except [`bundle::replay`], which reads a bundle
//! directory. Nothing in this crate opens a network connection.

pub mod bundle;
pub mod evaluate;
pub mod model;
pub mod normalize;
pub mod template;

pub const SCHEMA_VERSION: &str = "1.0";
pub const RULE_VERSION: &str = "1.0";
pub const ENGINE_VERSION: &str = env!("CARGO_PKG_VERSION");

/// Technical failures. These are never reported as a balance result.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EngineError {
    pub code: &'static str,
    pub message: String,
}

impl EngineError {
    pub fn new(code: &'static str, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
        }
    }
}

impl std::fmt::Display for EngineError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}: {}", self.code, self.message)
    }
}

impl std::error::Error for EngineError {}

pub type Result<T> = std::result::Result<T, EngineError>;
