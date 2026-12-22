//! Experimental, read-only Rust implementation of the ConfigSrc core
//! (RFC-C Alternative 2, Revision 3; feature level C0): manifest parsing, path rules,
//! expansion and discovery. Writes nothing, performs no network access and never
//! executes referenced artifacts. Validated against the shared, language-neutral
//! conformance corpus in `../../conformance`.
//!
//! ```no_run
//! use configsrc::{AccessPolicy, LookupOptions, LookupResult, resolve_config_source};
//! let result = resolve_config_source(&LookupOptions {
//!     directory: "/work/project/src".into(),
//!     boundary: "/work/project".into(),
//!     filename: "dprint.json".into(),
//!     candidates: vec![],
//!     access_policy: AccessPolicy { read_roots: vec!["/work/project".into()] },
//!     is_managed_output: None,
//!     limits: None,
//! })?;
//! if let LookupResult::Resolved { plan, .. } = result {
//!     println!("{:?}", plan.source.map(|op| op.artifact));
//! }
//! # Ok::<(), configsrc::Error>(())
//! ```

mod discovery;
mod error;
mod expand;
mod parse;
mod paths;

pub use discovery::{
    ConfigSrcState, LookupOptions, LookupResult, LookupStep, MANIFEST_FILENAME,
    resolve_config_source,
};
pub use error::{Code, Error, Result};
pub use expand::{
    ExpandOptions, ExpandedPlan, FilePlan, InputRecord, Limits, Operation, expand_manifest, fold,
};
pub use parse::{ImportEdge, Manifest, decode_manifest, parse_manifest};
pub use paths::{AccessPolicy, resolve_reference, validate_filename_key, validate_reference};
