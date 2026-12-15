use std::path::{Path, PathBuf};

use crate::error::{Code, Error, Result};
use crate::expand::{ExpandOptions, ExpandedPlan, FilePlan, Limits, expand_manifest};
use crate::paths::{AccessPolicy, is_within, lexists, normalize, validate_filename_key};

/// The only filename that participates in automatic discovery.
pub const MANIFEST_FILENAME: &str = ".config-src";

/// Whether `.config-src` was consulted at a directory, and with what outcome.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ConfigSrcState {
    NotConsulted,
    Absent,
    NoMapping,
    Mapped,
}

impl ConfigSrcState {
    pub fn as_str(self) -> &'static str {
        match self {
            ConfigSrcState::NotConsulted => "not-consulted",
            ConfigSrcState::Absent => "absent",
            ConfigSrcState::NoMapping => "no-mapping",
            ConfigSrcState::Mapped => "mapped",
        }
    }
}

/// One directory visited during discovery.
#[derive(Debug, Clone)]
pub struct LookupStep {
    pub directory: PathBuf,
    pub physical: Vec<String>,
    pub config_src: ConfigSrcState,
    pub root: bool,
}

/// Lookup outcome. Errors are returned separately; absent is not an error.
#[derive(Debug, Clone)]
pub enum LookupResult {
    Absent {
        trace: Vec<LookupStep>,
    },
    Native {
        path: PathBuf,
        directory: PathBuf,
        trace: Vec<LookupStep>,
    },
    Resolved {
        filename: String,
        directory: PathBuf,
        declared_in: PathBuf,
        plan: Box<FilePlan>,
        expanded: Box<ExpandedPlan>,
        managed_outputs: Vec<PathBuf>,
        trace: Vec<LookupStep>,
    },
}

/// Options for [`resolve_config_source`]. `candidates` defaults to `[filename]`.
pub struct LookupOptions<'a> {
    pub directory: PathBuf,
    pub boundary: PathBuf,
    pub filename: String,
    pub candidates: Vec<String>,
    pub access_policy: AccessPolicy,
    /// Identifies verified managed stubs (supplied by a ponyfill).
    pub is_managed_output: Option<&'a dyn Fn(&Path) -> bool>,
    pub limits: Option<Limits>,
}

/// Walks from `directory` up to `boundary` (inclusive), consulting the native physical
/// candidates and `.config-src`; the nearest applicable candidate wins. This is the
/// primitive a native tool or language server calls inside its own discovery loop.
pub fn resolve_config_source(options: &LookupOptions<'_>) -> Result<LookupResult> {
    let candidates = if options.candidates.is_empty() {
        vec![options.filename.clone()]
    } else {
        options.candidates.clone()
    };
    validate_filename_key(&options.filename)?;
    for candidate in &candidates {
        validate_filename_key(candidate)?;
    }
    if !candidates.contains(&options.filename) {
        return Err(Error::new(
            Code::InvalidPath,
            "requested filename is not one of the native candidates",
        ));
    }
    if !options.directory.is_absolute() || !options.boundary.is_absolute() {
        return Err(Error::new(
            Code::InvalidPath,
            "directory and boundary must be absolute",
        ));
    }
    let start = normalize(&options.directory);
    let stop = normalize(&options.boundary);
    if !is_within(&stop, &start) {
        return Err(Error::new(
            Code::InvalidPath,
            "the lookup directory must be inside the boundary",
        )
        .at(&start));
    }

    let mut trace = Vec::new();
    let mut consult = true;
    let mut current = start;
    loop {
        let mut physical = Vec::new();
        for candidate in &candidates {
            if lexists(&current.join(candidate))? {
                physical.push(candidate.clone());
            }
        }
        let mut step = LookupStep {
            directory: current.clone(),
            physical: physical.clone(),
            config_src: ConfigSrcState::NotConsulted,
            root: false,
        };

        if consult {
            let manifest_path = current.join(MANIFEST_FILENAME);
            let exists = std::fs::metadata(&manifest_path)
                .map(|m| m.is_file())
                .unwrap_or(false);
            if exists {
                // A broken encountered manifest never falls back.
                let expanded = expand_manifest(&ExpandOptions {
                    manifest_path: manifest_path.clone(),
                    access_policy: options.access_policy.clone(),
                    limits: options.limits,
                })?;
                step.root = expanded.root;
                let delegated: Vec<&String> = candidates
                    .iter()
                    .filter(|c| expanded.files.contains_key(*c))
                    .collect();
                if delegated.len() > 1 {
                    return Err(Error::new(
                        Code::ConfigConflict,
                        ".config-src maps several aliases of the same native family",
                    )
                    .at(&manifest_path));
                }
                if let Some(name) = delegated.first() {
                    step.config_src = ConfigSrcState::Mapped;
                    let mut managed = Vec::new();
                    for physical_name in &physical {
                        let absolute = current.join(physical_name);
                        if options.is_managed_output.is_some_and(|f| f(&absolute)) {
                            managed.push(absolute);
                        } else {
                            return Err(Error::new(Code::ConfigConflict, "a physical config and a .config-src mapping are in the same directory").at(absolute));
                        }
                    }
                    trace.push(step);
                    let plan = Box::new(expanded.files[*name].clone());
                    return Ok(LookupResult::Resolved {
                        filename: (*name).clone(),
                        directory: current,
                        declared_in: manifest_path,
                        plan,
                        expanded: Box::new(expanded),
                        managed_outputs: managed,
                        trace,
                    });
                }
                step.config_src = ConfigSrcState::NoMapping;
                if expanded.root {
                    consult = false;
                }
            } else {
                step.config_src = ConfigSrcState::Absent;
            }
        }
        trace.push(step);
        if let Some(name) = physical.first() {
            return Ok(LookupResult::Native {
                path: current.join(name),
                directory: current,
                trace,
            });
        }
        if current == stop {
            break;
        }
        match current.parent() {
            Some(parent) => current = parent.to_path_buf(),
            None => break,
        }
    }
    Ok(LookupResult::Absent { trace })
}
