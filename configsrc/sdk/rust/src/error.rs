use std::fmt;
use std::path::PathBuf;

/// Stable, machine-readable error codes shared by all implementations.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Code {
    ParseError,
    UnsupportedVersion,
    UnsupportedFeature,
    InvalidPath,
    AccessDenied,
    MissingReference,
    Cycle,
    LimitExceeded,
    ConfigConflict,
    IoError,
}

impl Code {
    /// The wire representation used by the conformance corpus.
    pub fn as_str(self) -> &'static str {
        match self {
            Code::ParseError => "PARSE_ERROR",
            Code::UnsupportedVersion => "UNSUPPORTED_VERSION",
            Code::UnsupportedFeature => "UNSUPPORTED_FEATURE",
            Code::InvalidPath => "INVALID_PATH",
            Code::AccessDenied => "ACCESS_DENIED",
            Code::MissingReference => "MISSING_REFERENCE",
            Code::Cycle => "CYCLE",
            Code::LimitExceeded => "LIMIT_EXCEEDED",
            Code::ConfigConflict => "CONFIG_CONFLICT",
            Code::IoError => "IO_ERROR",
        }
    }
}

/// Typed error carrying the logical path and import chain it concerns.
#[derive(Debug, Clone)]
pub struct Error {
    pub code: Code,
    pub message: String,
    pub path: Option<PathBuf>,
    pub chain: Vec<PathBuf>,
}

impl Error {
    pub(crate) fn new(code: Code, message: impl Into<String>) -> Self {
        Error {
            code,
            message: message.into(),
            path: None,
            chain: Vec::new(),
        }
    }

    pub(crate) fn at(mut self, path: impl Into<PathBuf>) -> Self {
        self.path = Some(path.into());
        self
    }

    pub(crate) fn via(mut self, chain: &[PathBuf]) -> Self {
        self.chain = chain.to_vec();
        self
    }

    pub(crate) fn fill(mut self, path: &std::path::Path, chain: &[PathBuf]) -> Self {
        if self.path.is_none() {
            self.path = Some(path.to_path_buf());
        }
        if self.chain.is_empty() {
            self.chain = chain.to_vec();
        }
        self
    }
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}: {}", self.code.as_str(), self.message)?;
        if let Some(path) = &self.path {
            write!(f, " ({})", path.display())?;
        }
        Ok(())
    }
}

impl std::error::Error for Error {}

pub type Result<T> = std::result::Result<T, Error>;
