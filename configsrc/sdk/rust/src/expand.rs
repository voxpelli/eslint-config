use std::collections::{BTreeMap, HashSet};
use std::io::Read;
use std::path::{Path, PathBuf};

use sha2::{Digest, Sha256};

use crate::error::{Code, Error, Result};
use crate::parse::{Manifest, decode_manifest, parse_manifest};
use crate::paths::{
    AccessPolicy, ResolvedPolicy, canonicalize, normalize, resolve_policy, resolve_reference,
};

/// Implementation settings, not specification semantics.
#[derive(Debug, Clone, Copy)]
pub struct Limits {
    pub max_depth: usize,
    pub max_contributions: usize,
    pub max_manifest_bytes: u64,
    pub max_total_bytes: u64,
}

impl Default for Limits {
    fn default() -> Self {
        Limits {
            max_depth: 64,
            max_contributions: 10_000,
            max_manifest_bytes: 1 << 20,
            max_total_bytes: 16 << 20,
        }
    }
}

/// One entry of the ordered operation stream.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Operation {
    /// `REPLACE` (`APPEND` arrives with layers in C2).
    pub op: &'static str,
    pub filename: String,
    pub artifact: PathBuf,
    pub canonical_artifact: PathBuf,
    pub declared_in: PathBuf,
    pub set: Option<String>,
    pub import_chain: Vec<PathBuf>,
}

/// The folded plan for one filename; replaced operations stay in `operations`.
#[derive(Debug, Clone)]
pub struct FilePlan {
    pub filename: String,
    pub source: Option<Operation>,
    pub layers: Vec<Operation>,
    pub operations: Vec<Operation>,
}

/// A manifest or artifact consulted during expansion.
#[derive(Debug, Clone)]
pub struct InputRecord {
    pub kind: &'static str,
    pub path: PathBuf,
    pub canonical_path: PathBuf,
    pub sha256: Option<String>,
}

/// The result of expanding a manifest.
#[derive(Debug, Clone)]
pub struct ExpandedPlan {
    pub manifest_path: PathBuf,
    pub root: bool,
    pub operations: Vec<Operation>,
    pub files: BTreeMap<String, FilePlan>,
    pub inputs: Vec<InputRecord>,
}

struct Expansion {
    policy: ResolvedPolicy,
    limits: Limits,
    active: Vec<PathBuf>,
    operations: Vec<Operation>,
    inputs: Vec<InputRecord>,
    seen: HashSet<PathBuf>,
    bytes_read: u64,
    root_flag: bool,
}

impl Expansion {
    fn read_manifest(
        &mut self,
        logical: &Path,
        canonical: &Path,
        chain: &[PathBuf],
    ) -> Result<(Manifest, String)> {
        let io = |e: std::io::Error| {
            Error::new(Code::IoError, format!("failed to read manifest: {e}"))
                .at(logical)
                .via(chain)
        };
        let metadata = std::fs::metadata(canonical).map_err(io)?;
        if !metadata.is_file() {
            return Err(Error::new(
                Code::MissingReference,
                "referenced manifest is not a regular file",
            )
            .at(logical)
            .via(chain));
        }
        if metadata.len() > self.limits.max_manifest_bytes
            || self.bytes_read + metadata.len() > self.limits.max_total_bytes
        {
            return Err(
                Error::new(Code::LimitExceeded, "manifest size limit exceeded")
                    .at(logical)
                    .via(chain),
            );
        }
        let mut bytes = Vec::new();
        std::fs::File::open(canonical)
            .map_err(io)?
            .take(self.limits.max_manifest_bytes + 1)
            .read_to_end(&mut bytes)
            .map_err(io)?;
        if bytes.len() as u64 > self.limits.max_manifest_bytes {
            return Err(
                Error::new(Code::LimitExceeded, "manifest size limit exceeded")
                    .at(logical)
                    .via(chain),
            );
        }
        self.bytes_read += bytes.len() as u64;
        let digest = Sha256::digest(&bytes)
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect::<String>();
        let manifest = decode_manifest(&bytes)
            .and_then(|text| parse_manifest(&text))
            .map_err(|e| e.fill(logical, chain))?;
        Ok((manifest, digest))
    }

    fn record(&mut self, input: InputRecord) {
        if self.seen.insert(input.path.clone()) {
            self.inputs.push(input);
        }
    }

    fn expand(&mut self, logical: &Path, chain: &[PathBuf]) -> Result<()> {
        if chain.len() > self.limits.max_depth {
            return Err(
                Error::new(Code::LimitExceeded, "import depth limit exceeded")
                    .at(logical)
                    .via(chain),
            );
        }
        let canonical = canonicalize(logical, &self.policy, &chain[..chain.len() - 1], "manifest")?;
        if self.active.contains(&canonical) {
            return Err(Error::new(Code::Cycle, "import cycle detected")
                .at(logical)
                .via(chain));
        }
        let (manifest, digest) = self.read_manifest(logical, &canonical, chain)?;
        self.record(InputRecord {
            kind: "manifest",
            path: logical.to_path_buf(),
            canonical_path: canonical.clone(),
            sha256: Some(digest),
        });
        if chain.len() == 1 {
            self.root_flag = manifest.root;
        }

        self.active.push(canonical);
        let result = self.emit(logical, chain, &manifest);
        self.active.pop();
        result
    }

    fn emit(&mut self, logical: &Path, chain: &[PathBuf], manifest: &Manifest) -> Result<()> {
        for edge in &manifest.extends {
            let target = resolve_reference(logical, &edge.source);
            let mut next = chain.to_vec();
            next.push(target.clone());
            self.expand(&target, &next)?;
        }
        for (filename, reference) in &manifest.sources {
            if self.operations.len() >= self.limits.max_contributions {
                return Err(Error::new(
                    Code::LimitExceeded,
                    "expanded contributions limit exceeded",
                )
                .at(logical)
                .via(chain));
            }
            let artifact = resolve_reference(logical, reference);
            let canonical_artifact = canonicalize(
                &artifact,
                &self.policy,
                chain,
                &format!("artifact for {filename}"),
            )?;
            let metadata = std::fs::metadata(&canonical_artifact).map_err(|e| {
                Error::new(Code::IoError, format!("failed to stat artifact: {e}"))
                    .at(&artifact)
                    .via(chain)
            })?;
            if !metadata.is_file() {
                return Err(
                    Error::new(Code::MissingReference, "artifact is not a regular file")
                        .at(&artifact)
                        .via(chain),
                );
            }
            self.record(InputRecord {
                kind: "artifact",
                path: artifact.clone(),
                canonical_path: canonical_artifact.clone(),
                sha256: None,
            });
            self.operations.push(Operation {
                op: "REPLACE",
                filename: filename.clone(),
                artifact,
                canonical_artifact,
                declared_in: logical.to_path_buf(),
                set: None,
                import_chain: chain.to_vec(),
            });
        }
        Ok(())
    }
}

/// Folds the operation stream into per-filename plans.
pub fn fold(operations: &[Operation]) -> BTreeMap<String, FilePlan> {
    let mut files: BTreeMap<String, FilePlan> = BTreeMap::new();
    for op in operations {
        let plan = files
            .entry(op.filename.clone())
            .or_insert_with(|| FilePlan {
                filename: op.filename.clone(),
                source: None,
                layers: Vec::new(),
                operations: Vec::new(),
            });
        plan.operations.push(op.clone());
        plan.source = Some(op.clone());
        plan.layers.clear();
    }
    files
}

/// Options for [`expand_manifest`].
#[derive(Debug, Clone, Default)]
pub struct ExpandOptions {
    pub manifest_path: PathBuf,
    pub access_policy: AccessPolicy,
    pub limits: Option<Limits>,
}

/// Expands a manifest into an ordered, inspectable plan. Read-only: no writes, no
/// network access, never executes referenced artifacts.
pub fn expand_manifest(options: &ExpandOptions) -> Result<ExpandedPlan> {
    if !options.manifest_path.is_absolute() {
        return Err(
            Error::new(Code::InvalidPath, "manifest path must be absolute")
                .at(&options.manifest_path),
        );
    }
    let mut state = Expansion {
        policy: resolve_policy(&options.access_policy)?,
        limits: options.limits.unwrap_or_default(),
        active: Vec::new(),
        operations: Vec::new(),
        inputs: Vec::new(),
        seen: HashSet::new(),
        bytes_read: 0,
        root_flag: false,
    };
    let logical = normalize(&options.manifest_path);
    state.expand(&logical, std::slice::from_ref(&logical))?;
    Ok(ExpandedPlan {
        manifest_path: logical,
        root: state.root_flag,
        files: fold(&state.operations),
        operations: state.operations,
        inputs: state.inputs,
    })
}
