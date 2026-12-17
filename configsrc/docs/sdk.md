# ConfigSrc SDKs: shared contract and integration guide

**Experimental. Nothing here is published.** Package, module and crate names are placeholders.

| Language | Location | Scope | Evidence |
|---|---|---|---|
| JavaScript (ESM, Node ^22.22.2 \|\| ^24.15.0 \|\| >=26.0.0) | `configsrc/src/core` (`configsrc/core` export) | Read-only core | 58/58 fixtures · `node --test test/conformance.test.js` |
| JavaScript | `configsrc/src/ponyfill` (`configsrc` export, `configsrc` bin) | Core + materialization (ESLint adapter) | Filesystem, crash, ESLint parity and LSP suites |
| Go (go.mod: 1.24.7) | `configsrc/sdk/go` | Read-only core | 58/58 fixtures + example · `go test ./...` |
| Rust (edition 2024) | `configsrc/sdk/rust` | Read-only core | 58/58 fixtures + doctest · `cargo test` |

The three cores are independent implementations ([ADR 0009](adr/0009-three-independent-cores.md)).
The [conformance corpus](../conformance/README.md) is the contract between them.

## 1. Shared data model

Names are idiomatic per language (`resolveConfigSource` / `ResolveConfigSource` /
`resolve_config_source`). The **values** are identical.

### Operations

`lookup(options) → absent | native | resolved`, or an error.

| Option | Meaning |
|---|---|
| `directory` | Absolute directory where the **tool's own** discovery starts (usually the directory of the file being linted or formatted) |
| `boundary` | Absolute, inclusive upper bound: the workspace folder or the tool's native search root |
| `filename` | The conventional filename the tool asks for, e.g. `ruff.toml` |
| `candidates` | The tool's native candidate list, in native priority order. Defaults to `[filename]`. |
| `accessPolicy.readRoots` | Directories whose canonical contents may be read: the workspace, plus explicitly trusted bindings |
| `isManagedOutput` | Optional predicate. Returns true for a physical file that is a verified ponyfill stub, so it does not conflict with its own delegation. |
| `limits` | Optional overrides (§6 of SPEC.md) |

Also: `parseManifest(text)`, `decodeManifest(bytes)`, `expandManifest({ manifestPath, accessPolicy, limits })`,
`fold(operations)`, `validateReference`, `validateFilenameKey`, `resolveReference`.

### Results

- **absent**: no native config and no delegation between `directory` and `boundary`. The tool
  falls back to its own defaults, as it does today.
- **native**: a physical candidate was found first: `path` and `directory`. The tool loads it as
  it does today.
- **resolved**: the nearest `.config-src` maps the requested filename:
  - `filename`: the mapped key, which may be a different alias than the one requested
  - `directory`: the declaring scope (provenance only, **not** a new project root)
  - `declaredIn`, and `plan` (`source`, `layers`, `operations` with provenance)
  - `expanded.inputs`: every manifest and artifact consulted
  - `managedOutputs`
- Every result carries a `trace`: one step per visited directory, with `physical`, `configSrc`
  (`not-consulted` | `absent` | `no-mapping` | `mapped`) and `root`.

### Errors

Every error has a stable `code` (SPEC.md §7), a message, and where applicable a `path`, the import
`chain` and remediation text. **An error is never "absent".** A tool MUST surface it as a
configuration error and MUST NOT silently fall back to defaults or to an ancestor configuration.

## 2. Integrating a tool or language server

ConfigSrc changes **where** a configuration file is found, nothing else. The integration is a few
lines inside the tool's existing discovery loop.

1. **Call lookup where you already look for your config file**, with your own candidate list and
   your own boundary. Do not walk the filesystem separately first.
2. **On `resolved`, load `plan.source.artifact` with your native loader.** Keep your native rules
   for resolving relative paths *inside* the artifact (they are relative to the artifact). Keep
   matching project files against your **own** project root, not against `directory` or the
   artifact's directory (RFC-C §04: three path contexts).
3. **If `plan.layers` is non-empty, and you cannot compose native layers in order, fail with
   `UNSUPPORTED_COMPOSITION`.** Do not pick the last layer. (C0 never produces layers; C2 will.)
4. **Watch `expanded.inputs`** (plus every `.config-src` in the trace whose state is `no-mapping`
   or `mapped`). A language server registers them through
   `workspace/didChangeWatchedFiles` dynamic registration, and invalidates its cached
   configuration when any of them changes. If live reload is not possible, document that a restart
   is needed.
5. **Report errors as configuration diagnostics** with the `code`, the `chain` and the remediation
   text. A malformed manifest means the configuration is broken, not missing.
6. **Respect explicit overrides.** A `--config` flag or an explicit API option bypasses ConfigSrc,
   as RFC-C §04 rule 1 requires; record that in your own provenance or debug output.
7. **Do not add LSP methods.** ConfigSrc needs none. Expose `explain`-style output through your
   existing debug or "show configuration" command if you have one.
8. **Trust stays native.** The SDKs never read artifact contents or execute them. If your config
   format is executable, your existing workspace-trust gate still applies to `plan.source`.

### Go

```go
result, err := configsrc.ResolveConfigSource(configsrc.LookupOptions{
    Directory:    filepath.Dir(documentPath),
    Boundary:     workspaceFolder,
    Filename:     "ruff.toml",
    Candidates:   []string{"pyproject.toml", "ruff.toml", ".ruff.toml"},
    AccessPolicy: configsrc.AccessPolicy{ReadRoots: []string{workspaceFolder}},
})
switch {
case err != nil:
    // publish a configuration diagnostic; do not fall back
case result.Status == "resolved":
    loadNative(result.Plan.Source.Artifact)
    watch(result.Expanded.Inputs)
case result.Status == "native":
    loadNative(result.Path)
}
```

The runnable version of this is `ExampleResolveConfigSource` in `sdk/go/example_test.go`.

### Rust

```rust
match configsrc::resolve_config_source(&LookupOptions {
    directory: document_dir.into(),
    boundary: workspace_folder.into(),
    filename: "dprint.json".into(),
    candidates: vec!["dprint.json".into(), ".dprint.json".into()],
    access_policy: AccessPolicy { read_roots: vec![workspace_folder.into()] },
    is_managed_output: None,
    limits: None,
})? {
    LookupResult::Resolved { plan, expanded, .. } => { /* load plan.source, watch expanded.inputs */ }
    LookupResult::Native { path, .. } => { /* load path */ }
    LookupResult::Absent { .. } => { /* defaults */ }
}
```

Run `cargo run --example lookup -- <dir> <boundary> <filename> [candidate...]` for a working CLI
example.

### JavaScript

```js
import { resolveConfigSource } from 'configsrc/core';

const result = await resolveConfigSource({
  accessPolicy: { readRoots: [workspaceFolder] },
  boundary: workspaceFolder,
  candidates: ['eslint.config.js', 'eslint.config.mjs', 'eslint.config.cjs'],
  directory: path.dirname(documentPath),
  filename: 'eslint.config.js',
});
```

Tools that cannot change their discovery today (ESLint, and so vscode-eslint) use the **ponyfill**
instead: `configsrc sync` writes a native `eslint.config.mjs` stub that the unmodified tool finds.
The integration tests show the ESLint CLI, Node API and vscode-eslint language server producing
identical diagnostics through the stub.

## 3. What the SDKs deliberately do not do

- Resolve packages (`node_modules`, Go modules, crates). A binding directory is installed by a
  package manager or a setup step and referenced by a relative path.
- Merge or parse native configuration contents.
- Write files. Only the JS ponyfill writes, through a lock and a journal.
- Download anything, or execute anything.
- Cache. Callers cache, keyed on `inputs` (manifest entries carry `sha256`).

## 4. Compatibility

No API or data format here is stable. Before a first release, the plan is: freeze the conformance
format, review the API names with at least one external tool maintainer (roadmap C6), and agree
on package names. Until then, depend on a commit, not a version.
