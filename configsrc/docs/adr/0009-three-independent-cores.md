# ADR 0009: Three cores (JS, Go, Rust) behind one conformance corpus

**Status:** Accepted (prototype) · **Date:** 2026-12-15

## Context

Language servers and tools are written in many languages (dprint, Ruff and Biome in Rust;
golangci-lint and gopls in Go; ESLint and TypeScript in JS). The user asked for libraries for
language servers and tools in JS, Go and Rust. Roadmap item C6 also calls for a second independent
core.

## Decision

- Implement the read-only core (parse, expand, discover) natively in each language with no shared
  code. Bindings (WASM, FFI) would only re-run the JS core, and so would not count as independent
  evidence.
- Each SDK runs the **same** `conformance/` corpus. A fixture is the contract; prose in SPEC.md
  explains it. A mutation check is part of the evidence: corrupting one expected code made all three
  suites fail.
- Only the JS package contains the ponyfill (writes). Go and Rust are read-only libraries for tools
  that integrate ConfigSrc natively within their own discovery loop.
- SDK APIs are idiomatic per language. The data model (statuses, error codes, trace states, plan
  fields) is identical; see `docs/sdk.md`.

## Consequences

- Three implementations means triple the maintenance for every grammar change, which deliberately
  raises the cost of growing the core.
- It surfaced real ambiguities: BOM handling, map ordering and the ELOOP errno differing between
  macOS and Linux. All of them are now fixtures or ADR 0004.
- None of the SDKs is published. Module paths and crate names are placeholders.
