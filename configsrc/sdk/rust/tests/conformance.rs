//! Runs the shared, language-neutral conformance corpus (../../conformance).
use std::fs;
use std::path::{Path, PathBuf};

use base64::Engine;
use configsrc::{
    AccessPolicy, Error, ExpandOptions, FilePlan, Limits, LookupOptions, LookupResult, LookupStep,
    Operation, expand_manifest, parse_manifest, resolve_config_source,
};
use serde_json::{Map, Value, json};

fn corpus() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../conformance")
}

fn from_token(root: &Path, token: &str) -> PathBuf {
    let mut path = root.to_path_buf();
    for segment in token.split('/') {
        if segment != "." {
            path.push(segment);
        }
    }
    path
}

fn to_token(root: &Path, absolute: &Path) -> String {
    match absolute.strip_prefix(root) {
        Ok(rel) => rel
            .components()
            .map(|c| c.as_os_str().to_string_lossy().into_owned())
            .collect::<Vec<_>>()
            .join("/"),
        Err(_) => format!(
            "<outside>/{}",
            absolute
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_default()
        ),
    }
}

fn copy_tree(src: &Path, dst: &Path) {
    for entry in fs::read_dir(src).unwrap() {
        let entry = entry.unwrap();
        let target = dst.join(entry.file_name());
        if entry.file_type().unwrap().is_dir() {
            fs::create_dir_all(&target).unwrap();
            copy_tree(&entry.path(), &target);
        } else {
            fs::copy(entry.path(), &target).unwrap();
        }
    }
}

fn strings(value: Option<&Value>) -> Vec<String> {
    value
        .and_then(Value::as_array)
        .map(|a| a.iter().map(|v| v.as_str().unwrap().to_string()).collect())
        .unwrap_or_default()
}

fn op_json(root: &Path, op: &Operation) -> Value {
    json!({
        "op": op.op,
        "artifact": to_token(root, &op.artifact),
        "declaredIn": to_token(root, &op.declared_in),
        "set": op.set,
        "importChain": op.import_chain.iter().map(|p| to_token(root, p)).collect::<Vec<_>>(),
    })
}

fn plan_json(root: &Path, plan: &FilePlan) -> Map<String, Value> {
    let mut map = Map::new();
    map.insert(
        "source".into(),
        plan.source.as_ref().map_or(Value::Null, |op| {
            Value::String(to_token(root, &op.artifact))
        }),
    );
    map.insert(
        "layers".into(),
        Value::Array(
            plan.layers
                .iter()
                .map(|op| Value::String(to_token(root, &op.artifact)))
                .collect(),
        ),
    );
    map.insert(
        "operations".into(),
        Value::Array(plan.operations.iter().map(|op| op_json(root, op)).collect()),
    );
    map
}

fn trace_json(root: &Path, trace: &[LookupStep]) -> Value {
    Value::Array(
        trace
            .iter()
            .map(|s| json!({ "directory": to_token(root, &s.directory), "physical": s.physical, "configSrc": s.config_src.as_str(), "root": s.root }))
            .collect(),
    )
}

fn limits(value: Option<&Value>) -> Option<Limits> {
    let map = value?.as_object()?;
    let mut limits = Limits::default();
    if let Some(v) = map.get("maxDepth").and_then(Value::as_u64) {
        limits.max_depth = v as usize;
    }
    if let Some(v) = map.get("maxContributions").and_then(Value::as_u64) {
        limits.max_contributions = v as usize;
    }
    if let Some(v) = map.get("maxManifestBytes").and_then(Value::as_u64) {
        limits.max_manifest_bytes = v;
    }
    if let Some(v) = map.get("maxTotalBytes").and_then(Value::as_u64) {
        limits.max_total_bytes = v;
    }
    Some(limits)
}

fn error_json(root: &Path, error: &Error) -> Value {
    let mut map = Map::new();
    map.insert("code".into(), Value::String(error.code.as_str().into()));
    map.insert(
        "chain".into(),
        Value::Array(
            error
                .chain
                .iter()
                .map(|p| Value::String(to_token(root, p)))
                .collect(),
        ),
    );
    if let Some(path) = &error.path {
        map.insert("path".into(), Value::String(to_token(root, path)));
    }
    json!({ "error": map })
}

fn run(root: &Path, request: &Value) -> Value {
    let read_roots = match request.get("readRoots") {
        Some(value) => strings(Some(value))
            .iter()
            .map(|t| from_token(root, t))
            .collect(),
        None => vec![root.to_path_buf()],
    };
    let policy = AccessPolicy { read_roots };
    let get = |key: &str| {
        request
            .get(key)
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string()
    };
    match request["kind"].as_str() {
        Some("parse") => match parse_manifest(&get("text")) {
            Ok(m) => json!({
                "status": "parsed",
                "manifest": {
                    "version": m.version,
                    "root": m.root,
                    "extends": m.extends.iter().map(|e| json!({ "source": e.source })).collect::<Vec<_>>(),
                    "sources": m.sources,
                }
            }),
            Err(e) => error_json(root, &e),
        },
        Some("expand") => match expand_manifest(&ExpandOptions {
            manifest_path: from_token(root, &get("manifest")),
            access_policy: policy,
            limits: limits(request.get("limits")),
        }) {
            Ok(plan) => {
                let files: Map<String, Value> = plan
                    .files
                    .iter()
                    .map(|(name, file)| (name.clone(), Value::Object(plan_json(root, file))))
                    .collect();
                let inputs: Vec<Value> = plan
                    .inputs
                    .iter()
                    .map(|i| json!({ "kind": i.kind, "path": to_token(root, &i.path) }))
                    .collect();
                json!({ "status": "resolved", "root": plan.root, "files": files, "inputs": inputs })
            }
            Err(e) => error_json(root, &e),
        },
        Some("lookup") => {
            let managed: Vec<PathBuf> = strings(request.get("managedOutputs"))
                .iter()
                .map(|t| from_token(root, t))
                .collect();
            let is_managed = |p: &Path| managed.iter().any(|m| m == p);
            let options = LookupOptions {
                directory: from_token(root, &get("directory")),
                boundary: from_token(root, &get("boundary")),
                filename: get("filename"),
                candidates: strings(request.get("candidates")),
                access_policy: policy,
                is_managed_output: Some(&is_managed),
                limits: limits(request.get("limits")),
            };
            match resolve_config_source(&options) {
                Ok(LookupResult::Absent { trace }) => {
                    json!({ "status": "absent", "trace": trace_json(root, &trace) })
                }
                Ok(LookupResult::Native {
                    path,
                    directory,
                    trace,
                }) => {
                    json!({ "status": "native", "path": to_token(root, &path), "directory": to_token(root, &directory), "trace": trace_json(root, &trace) })
                }
                Ok(LookupResult::Resolved {
                    filename,
                    directory,
                    declared_in,
                    plan,
                    managed_outputs,
                    trace,
                    ..
                }) => {
                    let mut map = plan_json(root, &plan);
                    map.insert("status".into(), "resolved".into());
                    map.insert("filename".into(), filename.into());
                    map.insert("directory".into(), to_token(root, &directory).into());
                    map.insert("declaredIn".into(), to_token(root, &declared_in).into());
                    map.insert(
                        "managedOutputs".into(),
                        Value::Array(
                            managed_outputs
                                .iter()
                                .map(|p| Value::String(to_token(root, p)))
                                .collect(),
                        ),
                    );
                    map.insert("trace".into(), trace_json(root, &trace));
                    Value::Object(map)
                }
                Err(e) => error_json(root, &e),
            }
        }
        other => panic!("unknown request kind {other:?}"),
    }
}

/// Keeps only keys present in expected objects; arrays compare exactly.
fn project(actual: &Value, expected: &Value) -> Value {
    match (actual, expected) {
        (Value::Object(a), Value::Object(e)) => Value::Object(
            e.keys()
                .map(|k| (k.clone(), project(a.get(k).unwrap_or(&Value::Null), &e[k])))
                .collect(),
        ),
        _ => actual.clone(),
    }
}

fn fixture_dirs(dir: &Path, out: &mut Vec<PathBuf>) {
    if dir.join("fixture.json").is_file() {
        out.push(dir.to_path_buf());
        return;
    }
    for entry in fs::read_dir(dir).unwrap() {
        let entry = entry.unwrap();
        if entry.file_type().unwrap().is_dir() {
            fixture_dirs(&entry.path(), out);
        }
    }
}

#[test]
fn conformance_corpus() {
    let mut dirs = Vec::new();
    fixture_dirs(&corpus(), &mut dirs);
    dirs.sort();
    assert!(!dirs.is_empty(), "no fixtures found");
    let mut failures = Vec::new();
    for dir in &dirs {
        let id = dir
            .strip_prefix(corpus())
            .unwrap()
            .to_string_lossy()
            .replace('\\', "/");
        let fixture: Value =
            serde_json::from_str(&fs::read_to_string(dir.join("fixture.json")).unwrap()).unwrap();
        assert_eq!(fixture["fixtureVersion"], 1, "{id}");
        let tmp = tempfile::tempdir().unwrap();
        let root = fs::canonicalize(tmp.path()).unwrap();
        if dir.join("fs").is_dir() {
            copy_tree(&dir.join("fs"), &root);
        }
        for file in fixture
            .get("writeFiles")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
        {
            let target = from_token(&root, file["path"].as_str().unwrap());
            fs::create_dir_all(target.parent().unwrap()).unwrap();
            let bytes = match file.get("base64").and_then(Value::as_str) {
                Some(b64) => base64::engine::general_purpose::STANDARD
                    .decode(b64)
                    .unwrap(),
                None => file
                    .get("text")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .as_bytes()
                    .to_vec(),
            };
            fs::write(target, bytes).unwrap();
        }
        for link in fixture
            .get("symlinks")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
        {
            let target = from_token(&root, link["path"].as_str().unwrap());
            fs::create_dir_all(target.parent().unwrap()).unwrap();
            #[cfg(unix)]
            std::os::unix::fs::symlink(link["target"].as_str().unwrap(), &target).unwrap();
        }
        let cases: Vec<(Value, Value)> = match fixture.get("cases").and_then(Value::as_array) {
            Some(cases) => cases
                .iter()
                .map(|c| (c["request"].clone(), c["expected"].clone()))
                .collect(),
            None => vec![(fixture["request"].clone(), fixture["expected"].clone())],
        };
        for (index, (request, expected)) in cases.iter().enumerate() {
            let actual = project(&run(&root, request), expected);
            if &actual != expected {
                failures.push(format!(
                    "{id} case {index}\n  actual:   {actual}\n  expected: {expected}"
                ));
            }
        }
        for token in strings(fixture.get("assertAbsent")) {
            if from_token(&root, &token).symlink_metadata().is_ok() {
                failures.push(format!("{id}: {token} must not exist"));
            }
        }
    }
    println!("{} fixtures", dirs.len());
    assert!(
        failures.is_empty(),
        "{} failing case(s):\n{}",
        failures.len(),
        failures.join("\n")
    );
}
