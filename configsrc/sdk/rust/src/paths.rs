use std::io;
use std::path::{Component, Path, PathBuf};

use crate::error::{Code, Error, Result};

fn has_control(value: &str) -> bool {
    value.chars().any(|c| c <= '\u{1F}' || c == '\u{7F}')
}

fn has_uri_scheme(value: &str) -> bool {
    let mut chars = value.chars();
    match chars.next() {
        Some(c) if c.is_ascii_alphabetic() => {}
        _ => return false,
    }
    for c in chars {
        if c == ':' {
            return true;
        }
        if !(c.is_ascii_alphanumeric() || c == '+' || c == '.' || c == '-') {
            return false;
        }
    }
    false
}

fn has_drive_prefix(value: &str) -> bool {
    let bytes = value.as_bytes();
    bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':'
}

/// Validates a portable reference string (an `extends` or `sources` value).
pub fn validate_reference(value: &str, location: &str) -> Result<()> {
    let fail = |reason: &str| {
        Err(Error::new(
            Code::InvalidPath,
            format!("invalid path in {location}: {reason}"),
        ))
    };
    if value.is_empty() {
        return fail("empty path");
    }
    if has_control(value) {
        return fail("control characters are not allowed");
    }
    if value.contains('\\') {
        return fail("backslashes are not allowed; use \"/\"");
    }
    if value.starts_with("//") {
        return fail("UNC paths are not allowed");
    }
    if value.starts_with('/') {
        return fail("absolute paths are not allowed");
    }
    if has_drive_prefix(value) {
        return fail("drive-prefixed paths are not allowed");
    }
    if has_uri_scheme(value) {
        return fail("URIs are not allowed");
    }
    let segments: Vec<&str> = value.split('/').collect();
    if segments[0] != "." && segments[0] != ".." {
        return fail("must start with \"./\" or \"../\"");
    }
    for (index, segment) in segments.iter().enumerate() {
        if segment.is_empty() {
            return fail("empty path segments are not allowed");
        }
        if *segment == "." && index != 0 {
            return fail("\".\" segments are only allowed first");
        }
    }
    let last = segments[segments.len() - 1];
    if segments.len() < 2 || last == "." || last == ".." {
        return fail("the path must name a file");
    }
    Ok(())
}

/// Validates a `sources` key: an exact, case-sensitive basename.
pub fn validate_filename_key(key: &str) -> Result<()> {
    let fail = |reason: &str| {
        Err(Error::new(
            Code::InvalidPath,
            format!("invalid filename key {key:?}: {reason}"),
        ))
    };
    if key.is_empty() {
        return fail("empty name");
    }
    if has_control(key) {
        return fail("control characters are not allowed");
    }
    if key.contains('/') || key.contains('\\') {
        return fail("must be a basename");
    }
    if key == "." || key == ".." {
        return fail("\".\" and \"..\" are not filenames");
    }
    if has_uri_scheme(key) {
        return fail("URIs are not allowed");
    }
    Ok(())
}

/// Lexical normalization (no filesystem access), like Node's `path.resolve`.
pub(crate) fn normalize(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for component in path.components() {
        match component {
            Component::ParentDir => {
                out.pop();
            }
            Component::CurDir => {}
            other => out.push(other.as_os_str()),
        }
    }
    out
}

/// Resolves a validated reference against the declaring manifest's logical path.
pub fn resolve_reference(manifest_logical_path: &Path, reference: &str) -> PathBuf {
    let mut target = manifest_logical_path
        .parent()
        .unwrap_or(Path::new("/"))
        .to_path_buf();
    for segment in reference.split('/') {
        target.push(segment);
    }
    normalize(&target)
}

/// Absolute directories; canonical targets must lie within one of them.
#[derive(Debug, Clone, Default)]
pub struct AccessPolicy {
    pub read_roots: Vec<PathBuf>,
}

pub(crate) struct ResolvedPolicy {
    roots: Vec<PathBuf>,
}

pub(crate) fn resolve_policy(policy: &AccessPolicy) -> Result<ResolvedPolicy> {
    if policy.read_roots.is_empty() {
        return Err(Error::new(
            Code::AccessDenied,
            "an access policy with at least one read root is required",
        ));
    }
    let mut roots = Vec::new();
    for root in &policy.read_roots {
        if !root.is_absolute() {
            return Err(Error::new(Code::AccessDenied, "read roots must be absolute").at(root));
        }
        roots.push(std::fs::canonicalize(root).map_err(|e| {
            Error::new(Code::IoError, format!("failed to resolve read root: {e}")).at(root)
        })?);
    }
    Ok(ResolvedPolicy { roots })
}

// `io::ErrorKind::FilesystemLoop` is unstable; use the platform errno instead.
#[cfg(any(
    target_os = "macos",
    target_os = "ios",
    target_os = "freebsd",
    target_os = "openbsd",
    target_os = "netbsd"
))]
const ELOOP: i32 = 62;
#[cfg(not(any(
    target_os = "macos",
    target_os = "ios",
    target_os = "freebsd",
    target_os = "openbsd",
    target_os = "netbsd"
)))]
const ELOOP: i32 = 40;

pub(crate) fn canonicalize(
    logical: &Path,
    policy: &ResolvedPolicy,
    chain: &[PathBuf],
    what: &str,
) -> Result<PathBuf> {
    let canonical = std::fs::canonicalize(logical).map_err(|e| {
        let code = if matches!(
            e.kind(),
            io::ErrorKind::NotFound | io::ErrorKind::NotADirectory
        ) {
            Code::MissingReference
        } else if e.raw_os_error() == Some(ELOOP) {
            Code::Cycle
        } else {
            Code::IoError
        };
        Error::new(code, format!("failed to resolve {what}: {e}"))
            .at(logical)
            .via(chain)
    })?;
    if policy.roots.iter().any(|root| canonical.starts_with(root)) {
        Ok(canonical)
    } else {
        Err(Error::new(
            Code::AccessDenied,
            format!("referenced {what} resolves outside the approved read roots"),
        )
        .at(logical)
        .via(chain))
    }
}

pub(crate) fn is_within(parent: &Path, child: &Path) -> bool {
    child.starts_with(parent)
}

pub(crate) fn lexists(path: &Path) -> Result<bool> {
    match std::fs::symlink_metadata(path) {
        Ok(_) => Ok(true),
        Err(e)
            if matches!(
                e.kind(),
                io::ErrorKind::NotFound | io::ErrorKind::NotADirectory
            ) =>
        {
            Ok(false)
        }
        Err(e) => {
            Err(Error::new(Code::IoError, format!("failed to inspect candidate: {e}")).at(path))
        }
    }
}
