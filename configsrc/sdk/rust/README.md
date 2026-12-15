# ConfigSrc Rust SDK (experimental)

Read-only Rust implementation of the ConfigSrc core at feature level **C0**: manifest
parsing, path rules, expansion (`expand_manifest`) and discovery (`resolve_config_source`).
It writes nothing, performs no network access and never executes referenced artifacts.

Status: **experimental, unpublished** (crate name `configsrc` is not reserved). Validated
against the shared conformance corpus (`../../conformance`).

```sh
cargo test                                            # conformance corpus + doctest
cargo run --example lookup -- <dir> <boundary> <filename> [candidate...]
```

See [`../../docs/sdk.md`](../../docs/sdk.md) for the shared API contract.
