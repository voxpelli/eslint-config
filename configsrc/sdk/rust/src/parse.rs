use std::collections::BTreeMap;

use toml::{Table, Value};

use crate::error::{Code, Error, Result};
use crate::paths::{validate_filename_key, validate_reference};

/// A normalized `extends` entry.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ImportEdge {
    pub source: String,
}

/// The normalized manifest model at feature level C0. `sources` is a BTreeMap, so
/// iteration is in UTF-8 byte order (== Unicode code point order), the order shared by
/// every implementation.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Manifest {
    pub version: i64,
    pub root: bool,
    pub extends: Vec<ImportEdge>,
    pub sources: BTreeMap<String, String>,
}

const V1_TOP_LEVEL: [&str; 7] = [
    "version", "root", "extends", "sources", "layers", "defaults", "sets",
];
const DEFERRED_TOP: [&str; 3] = ["layers", "defaults", "sets"];
const V1_EDGE: [&str; 4] = ["source", "include", "add", "remove"];
const DEFERRED_EDGE: [&str; 3] = ["include", "add", "remove"];

fn schema(message: impl Into<String>) -> Error {
    Error::new(Code::ParseError, message)
}

fn sorted_keys(table: &Table) -> Vec<&String> {
    let mut keys: Vec<&String> = table.keys().collect();
    keys.sort();
    keys
}

/// Decodes strict UTF-8 manifest bytes, ignoring a leading BOM.
pub fn decode_manifest(bytes: &[u8]) -> Result<String> {
    let text = std::str::from_utf8(bytes)
        .map_err(|_| Error::new(Code::ParseError, "manifest is not valid UTF-8"))?;
    Ok(text.strip_prefix('\u{feff}').unwrap_or(text).to_string())
}

/// Parses and structurally validates a manifest without filesystem access.
pub fn parse_manifest(text: &str) -> Result<Manifest> {
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    let data: Table = text.parse().map_err(|e: toml::de::Error| {
        Error::new(Code::ParseError, format!("invalid TOML: {}", e.message()))
    })?;

    match data.get("version") {
        None => {
            return Err(Error::new(
                Code::UnsupportedVersion,
                "manifest is missing the required \"version = 1\"",
            ));
        }
        Some(Value::Integer(1)) => {}
        Some(_) => {
            return Err(Error::new(
                Code::UnsupportedVersion,
                "unsupported manifest version; only version = 1 is supported",
            ));
        }
    }
    let keys = sorted_keys(&data);
    if let Some(key) = keys
        .iter()
        .find(|key| !V1_TOP_LEVEL.contains(&key.as_str()))
    {
        return Err(schema(format!("unknown field {key:?}")));
    }
    if let Some(key) = keys.iter().find(|key| DEFERRED_TOP.contains(&key.as_str())) {
        return Err(Error::new(
            Code::UnsupportedFeature,
            format!("field {key:?} is not supported by this implementation yet (planned for C2)"),
        ));
    }

    let root = match data.get("root") {
        None => false,
        Some(Value::Boolean(value)) => *value,
        Some(_) => return Err(schema("\"root\" must be a boolean")),
    };

    let extends = match data.get("extends") {
        None => Vec::new(),
        Some(value) => normalize_extends(value)?,
    };

    let mut sources = BTreeMap::new();
    match data.get("sources") {
        None => {}
        Some(Value::Table(table)) => {
            for key in sorted_keys(table) {
                validate_filename_key(key)?;
                let Some(Value::String(path)) = table.get(key) else {
                    return Err(schema(format!("sources.{key:?} must be a string path")));
                };
                validate_reference(path, &format!("sources.{key}"))?;
                sources.insert(key.clone(), path.clone());
            }
        }
        Some(_) => return Err(schema("\"sources\" must be a table")),
    }

    Ok(Manifest {
        version: 1,
        root,
        extends,
        sources,
    })
}

fn normalize_extends(value: &Value) -> Result<Vec<ImportEdge>> {
    let items = match value {
        Value::String(source) => {
            validate_reference(source, "extends")?;
            return Ok(vec![ImportEdge {
                source: source.clone(),
            }]);
        }
        Value::Array(items) => items,
        _ => {
            return Err(schema(
                "\"extends\" must be a string, an array of strings or an array of tables",
            ));
        }
    };
    let strings = items.iter().filter(|item| item.is_str()).count();
    let tables = items.iter().filter(|item| item.is_table()).count();
    if !items.is_empty() && strings != items.len() && tables != items.len() {
        return Err(schema("\"extends\" must not mix strings and tables"));
    }
    let mut edges = Vec::with_capacity(items.len());
    for (index, item) in items.iter().enumerate() {
        match item {
            Value::String(source) => {
                validate_reference(source, "extends")?;
                edges.push(ImportEdge {
                    source: source.clone(),
                });
            }
            Value::Table(table) => {
                for key in sorted_keys(table) {
                    if !V1_EDGE.contains(&key.as_str()) {
                        return Err(schema(format!("unknown field {key:?} in extends[{index}]")));
                    }
                    if DEFERRED_EDGE.contains(&key.as_str()) {
                        return Err(Error::new(
                            Code::UnsupportedFeature,
                            format!(
                                "selection field {key:?} in extends[{index}] is not supported yet (planned for C2)"
                            ),
                        ));
                    }
                }
                match table.get("source") {
                    None => return Err(schema(format!("extends[{index}] is missing \"source\""))),
                    Some(Value::String(source)) => {
                        validate_reference(source, "extends.source")?;
                        edges.push(ImportEdge {
                            source: source.clone(),
                        });
                    }
                    Some(_) => {
                        return Err(Error::new(
                            Code::InvalidPath,
                            format!("invalid path in extends[{index}].source: expected a string"),
                        ));
                    }
                }
            }
            _ => return Err(schema("\"extends\" entries must be strings or tables")),
        }
    }
    Ok(edges)
}
