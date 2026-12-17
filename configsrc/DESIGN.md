# Design doc: ConfigSrc reference resolver and ponyfill

| | |
|---|---|
| **Status** | Implemented as an experimental prototype (C0 + C1). Not reviewed or approved for release. |
| **Last updated** | 2026-12-15 |
| **Source** | RFC-C Alternative 2, Revision 3 (proposal); implementation handover |
| **Related** | [SPEC.md](SPEC.md) · [STATUS.md](STATUS.md) · [ROADMAP.md](ROADMAP.md) · [ADRs](docs/adr/README.md) · [SDK guide](docs/sdk.md) |

## Context and scope

Shared configuration is distributed as packages: `@voxpelli/eslint-config`, TypeScript bases and
formatter presets. Every consuming project still needs a native stub per tool to point at them, and
every tool has its own way to express that pointer: an ESLint re-export, a TS `extends`, a dprint
URL. Nothing ties the stubs together, nothing detects when one drifts, and language servers find
configuration with their own discovery loops.

RFC-C Alternative 2 proposes a single TOML file, `.config-src`, that maps **conventional config
filenames** to local files. It is reusable by both projects and distributions. This document
describes how the reference implementation realises that proposal for milestones C0 (read-only
resolver) and C1 (ESLint materialization), and the libraries for other languages.

**In scope:** manifest grammar (C0 subset), deterministic expansion, filename discovery, an
ESLint ponyfill with safe writes, read-only SDKs in JS, Go and Rust, and the conformance corpus.

**Out of scope:** named sets, defaults and layers (C2); adapters beyond ESLint (C3); package-manager
bindings; native upstream adoption (C5); publishing.

```
                 ┌──────────── project ─────────────┐
 .config-src ──▶ │ extends ./policy-deps/…/.config-src ──▶ "eslint.config.js" = "./index.js"
                 └──────────────────────────────────┘
        │ resolve (core: read-only)                   │ sync (ponyfill: writes)
        ▼                                             ▼
  plan + provenance + inputs              eslint.config.mjs  (1-line re-export)
        │                                             │
  Go / Rust / JS tools call the            unmodified ESLint CLI, Node API,
  SDK in their discovery loop              vscode-eslint language server
```

## Goals and non-goals

### Goals

1. **Same effective policy everywhere.** CLI, Node API and language server see identical
   configuration. *Measured by:* parity and LSP tests comparing config choice, ignores, effective
   per-file config, findings and fixes against a handwritten baseline.
2. **Never destroy user bytes.** The ponyfill writes only files it can prove it owns, and survives
   crashes and concurrency. *Measured by:* filesystem suite with tree snapshots, inode and mtime
   checks, crash injection at every transaction step, and the Node permission model.
3. **Deterministic and portable.** The same input gives the same plan in every implementation.
   *Measured by:* one corpus, three independent cores, and a mutation check.
4. **Fail closed, stay inspectable.** Every error has a stable code, a path, an import chain and
   remediation. Absent is never confused with broken.
5. **Small.** A core implementable with no runtime dependencies beyond a TOML parser. *Today:*
   860 lines of JS, 754 of Go and 1,026 of Rust (non-test source).

### Non-goals

- Merging, validating or understanding native configuration contents.
- Resolving packages, downloading, or executing anything (including providers and config files).
- A new LSP method, an editor plugin, a task runner, or a universal rule format.
- Replacing tools' explicit `--config` overrides.
- Stability: this prototype freezes no schema, CLI or API.

## Design

### Overview

Two layers with a hard boundary between them:

| Layer | Writes? | Executes? | Knows tools? | Languages |
|---|---|---|---|---|
| **Core**: parse → expand → discover | Never | Never | No: filenames are opaque strings | JS, Go, Rust |
| **Ponyfill**: plan → sync / check / clean | Owned outputs only | Never | Through static adapters (ESLint today) | JS |

A unit test enforces the boundary: core and ponyfill modules may not import network, subprocess,
worker or code-evaluation modules, and the core may not call any write API.

### Manifest and expansion

The grammar is `version`, `root`, `extends` and `sources` ([SPEC §3](SPEC.md#3-fields)). Deferred
vocabulary is recognised and rejected explicitly ([ADR 0002](docs/adr/0002-c0-feature-gate.md)).

Expansion is a depth-first walk producing an **ordered operation stream**. Each manifest expands its
`extends` in declared order, then emits `REPLACE` operations for its own `sources` in code-point key
order. Each operation records `declaredIn`, `importChain` and `set`. The stream is folded per
filename: the last `REPLACE` wins, and the replaced operations stay visible for `explain`.

Security checks run *during* the walk, before anything is read:

- reference syntax ([ADR 0003](docs/adr/0003-path-reference-rules.md))
- canonicalization, with each target checked against the canonical read roots
- cycle detection on an active stack of canonical identities (which also catches symlink aliases)
- depth, operation and byte limits

The walk also records `inputs` (every manifest and artifact, with manifest digests), so callers
can cache and invalidate.

### Discovery

`resolveConfigSource` walks from the tool's own start directory to its own boundary. At each level
it compares physical candidates (the tool's alias list) with the nearest manifest's mappings, and
the nearest decision wins ([SPEC §5](SPEC.md#5-discovery)). Same-scope physical-plus-delegated is a
conflict, unless the physical file is a ponyfill stub verified through the injected `isManagedOutput`
predicate. That predicate is how the core stays ignorant of the ponyfill. Encountered manifests are
expanded fully and fail closed ([ADR 0008](docs/adr/0008-discovery-fails-closed.md)).

### Ponyfill: plan and materialization

`computeProjectPlan` turns the expanded plan, the adapters, the current filesystem and the state file
into one action per output: `create`, `update`, `unchanged`, `adopt`, `refresh`, `retire`,
`retire-pending`, `forget` or `conflict`. The plan is pure; every command except `sync` and `clean`
stops there.

The ESLint adapter renders a three-line ESM re-export into `eslint.config.mjs`
([ADR 0005](docs/adr/0005-eslint-adapter-stub.md)). Re-exporting, rather than copying, keeps the
policy in its package and keeps ESLint's own module semantics and trust.

### Ponyfill: ownership and transactions

`.config-src.state.json` records each owned output with its adapter, family and `bytesHash`. Every
key is allowlisted against the adapters' output names, so a hostile state file cannot name
`../../etc/x`. Ownership means the bytes on disk equal the recorded hash. Anything else is
`UNMANAGED_OUTPUT` or `DIRTY_OUTPUT`, and is reported, never overwritten.

`sync` runs under a lock that is never stolen, and in a roll-forward journal with
compare-before-mutate ([ADR 0006](docs/adr/0006-lock-and-journal.md)):

```
lock ─▶ recover pending journal ─▶ plan ─▶ stage files ─▶ write journal
     ─▶ for each op: re-check precondition → link/rename/unlink
     ─▶ write state atomically ─▶ remove txn dir ─▶ unlock
```

### APIs

| Surface | Entry points |
|---|---|
| JS core (`configsrc/core`) | `parseManifest`, `expandManifest`, `fold`, `resolveConfigSource`, path validators, `ConfigSrcError` |
| JS ponyfill (`configsrc`) | The commands `resolve`, `explain`, `plan`, `sync`, `check`, `clean` as functions returning `{ exitCode, result }`; `bin/configsrc` |
| Go (`sdk/go`) | `ParseManifest`, `ExpandManifest`, `ResolveConfigSource`, `*configsrc.Error{Code}` |
| Rust (`sdk/rust`) | `parse_manifest`, `expand_manifest`, `resolve_config_source`, `Error { code }` |

All share the data model in [docs/sdk.md](docs/sdk.md).

### Data storage

No database. Four project-local artifacts: `.config-src` (authored), the generated outputs, the
state file (committed with the outputs), and the transient lock and transaction directories. State
is canonical JSON with sorted keys, so diffs are reviewable.

## Alternatives considered

| Alternative | Why not (for now) |
|---|---|
| **Original RFC-C**: project + provider manifests with tool IDs and profiles | Two formats and a tool registry for a problem filenames already solve. Kept as the reference RFC. |
| **Copy policy into the project** (vendoring, codegen of full configs) | Duplicates rules, loses upgrades, and diffs drown reviews. Re-exports keep one source of truth. |
| **Load the dependency config directly** (no stub, `--config node_modules/…`) | Tested and **not equivalent**: neostandard resolves `.gitignore` from `process.cwd()`, and editors don't pass `--config`. |
| **Symlink outputs** to the artifact | Breaks relative imports inside the artifact, behaves differently on Windows, and ownership can't be hashed. Symlinked destinations are refused. |
| **Package specifiers in the grammar** (`@scope/pkg/.config-src`) | Requires runtime-specific resolution in every SDK. The RFC keeps it in bindings. |
| **Single implementation plus FFI bindings** | Cheaper, but gives no independent evidence that the spec is implementable ([ADR 0009](docs/adr/0009-three-independent-cores.md)). |
| **Rollback journal; stealing stale locks** | Rollback means owning copies of user files, and stale-lock heuristics are unsafe across containers ([ADR 0006](docs/adr/0006-lock-and-journal.md)). |
| **Lazy per-filename discovery** | The answer would depend on lookup order, and broken policy would stay hidden ([ADR 0008](docs/adr/0008-discovery-fails-closed.md)). |

## Cross-cutting concerns

### Security

- **Threats:** a malicious or broken manifest in a dependency, symlink tricks, path traversal, a
  hostile state file, resource exhaustion, and code execution through config artifacts.
- **Mitigations:** strict reference grammar; canonical read roots, where any binding outside the
  project must be granted explicitly (`--allow-read`); canonical cycle detection; limits; artifacts
  never read or executed (proven by a sentinel test and import-boundary tests); allowlisted state
  keys; no write through symlinks; exclusive creates.
- **Residual:** native trust is unchanged. ESLint still executes the policy package when it lints,
  exactly as with a handwritten re-export. There is also a one-syscall race between compare and
  `rename()`. `root = true` is not a sandbox.

### Privacy

No telemetry, network access or user data. State and lock files hold hashes, relative paths, a
hostname and a PID, and the lock data is deleted on unlock.

### Reliability and recovery

Idempotent `sync` (verified on bytes, inode and mtime); crash-consistent through the journal;
`RECOVERY_REQUIRED` instead of guessing; read-only commands proven write-free under
`node --permission`.

### Observability

`explain` and `resolve --json` show the lookup trace, import chains, replaced operations, the
adapter and the materialization action. Every error carries `code`, `path`, `chain` and
`remediation`. `check` gives CI-friendly exit codes.

### Performance

Lookup cost is a full expansion of the nearest manifest graph, bounded by limits. It is cheap at
realistic sizes, but has not been benchmarked. Tools cache on `inputs` digests.

### Compatibility and migration

No change for projects without `.config-src`. The ponyfill can adopt identical existing files
(`--adopt`), and can be removed per output (`clean`). If a tool gains native discovery later, the
stub is retired and the same manifest keeps working.

### Accessibility and internationalisation

CLI output is plain text with `--json` for tooling. Paths with spaces, `#`, `%`, quotes and
non-ASCII characters are tested. Messages are English only.

### Testing

Conformance corpus (×3 languages), filesystem safety and crash suites, real ESLint parity and a
real language server. See [STATUS.md](STATUS.md) for counts, versions and what is untested
(macOS, Windows, a real editor GUI).

## Open questions

See [ROADMAP.md § Open questions](ROADMAP.md#open-questions): TOML 1.1, bare relative references,
the ownership model, and the final name and version key.
