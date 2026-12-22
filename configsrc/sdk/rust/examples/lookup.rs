//! `cargo run --example lookup -- <directory> <boundary> <filename> [candidate...]`
//!
//! Prints the discovery outcome and the files a tool or language server should watch.
use configsrc::{AccessPolicy, LookupOptions, LookupResult, resolve_config_source};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let [directory, boundary, filename, candidates @ ..] = args.as_slice() else {
        eprintln!("usage: lookup <directory> <boundary> <filename> [candidate...]");
        std::process::exit(2);
    };
    let directory = std::fs::canonicalize(directory)?;
    let boundary = std::fs::canonicalize(boundary)?;
    let result = resolve_config_source(&LookupOptions {
        directory,
        boundary: boundary.clone(),
        filename: filename.clone(),
        candidates: candidates.to_vec(),
        access_policy: AccessPolicy {
            read_roots: vec![boundary],
        },
        is_managed_output: None,
        limits: None,
    });
    match result {
        Ok(LookupResult::Absent { .. }) => println!("absent"),
        Ok(LookupResult::Native { path, .. }) => println!("native {}", path.display()),
        Ok(LookupResult::Resolved { plan, expanded, .. }) => {
            if let Some(source) = plan.source {
                println!("resolved {}", source.artifact.display());
            }
            for input in &expanded.inputs {
                println!("watch {}", input.path.display());
            }
        }
        Err(error) => {
            eprintln!("{error}");
            std::process::exit(2);
        }
    }
    Ok(())
}
