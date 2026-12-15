# ConfigSrc conformance corpus

Language-neutral, executable fixtures for the read-only core: parse, expand and discover. Three
independent implementations run every fixture in this directory:

| Runner | Command (from `configsrc/`) |
|---|---|
| JavaScript | `node --test test/conformance.test.js` |
| Go | `cd sdk/go && go test ./...` |
| Rust | `cd sdk/rust && cargo test` |

Fixture format version: **1** (experimental). The corpus covers the C0 subset of
[SPEC.md](../SPEC.md). Ponyfill behaviour (writes, state, recovery) is tested in
`test/filesystem/`, not here, because it is not part of the format.

## Inventory

| Group | Fixtures | What it pins |
|---|---|---|
| `syntax/` | 7 | Manifest shapes, invalid manifests, deferred C2 vocabulary, invalid filename keys and references, invalid UTF-8, BOM, validation order |
| `resolution/` | 11 | `extends` forms and order, replacement, nesting, diamonds without de-duplication, `root` not stopping imports, code-point key order (including keys above U+FFFF) |
| `paths/` | 4 | Parent traversal within roots, logical (pre-symlink) origin, spaces/Unicode, case-sensitive keys |
| `security/` | 16 | Empty read roots, cycles (self, indirect, via symlink alias), symlink loops and escapes, read roots, trusted bindings, missing references, directories as artifacts, depth/contribution/size/total-bytes limits, no code execution |
| `discovery/` | 20 | Nearest wins, no implicit merge, same-scope conflicts, alias families, candidate order and defaults, any entry (directory, dangling symlink) counting as present, managed stubs, `root` stopping ConfigSrc but not native lookup, boundaries, failing closed on broken manifests |

58 fixtures in total, several with multiple cases.

## Layout

```
<group>/<name>/
  fixture.json     metadata, request and expected result
  fs/              files copied verbatim into a fresh temporary directory (optional)
```

The runner copies `fs/` into a new temporary directory, canonicalizes that directory, applies
`writeFiles` and `symlinks`, runs the request, compares, and deletes the directory.

## `fixture.json`

| Field | Required | Meaning |
|---|---|---|
| `fixtureVersion` | yes | `1` |
| `description` | yes | One sentence stating the rule under test |
| `requires` | no | Capabilities the platform must have. Currently only `"symlinks"`. A runner that lacks one MUST report the fixture as **skipped**, not passed. |
| `symlinks` | no | `[{ "path", "target" }]`. `target` is written verbatim (relative targets stay relative). |
| `writeFiles` | no | `[{ "path", "text" }]` or `[{ "path", "base64" }]` for bytes that cannot live in git as-is (invalid UTF-8) |
| `assertAbsent` | no | Paths that MUST NOT exist after the request (e.g. a sentinel a malicious artifact would create if executed) |
| `request` + `expected` | one of | A single case |
| `cases` | one of | `[{ "name"?, "request", "expected" }]` |

All paths are **tokens**: `/`-separated and relative to the temporary root. Results are normalized
back to tokens. A path outside the root is rendered as `<outside>/<basename>`.

### Requests

| `kind` | Fields | Calls |
|---|---|---|
| `parse` | `text` | `parseManifest(text)` |
| `expand` | `manifest`, `readRoots?`, `limits?` | `expandManifest(...)` |
| `lookup` | `directory`, `boundary`, `filename`, `candidates?`, `readRoots?`, `managedOutputs?`, `limits?` | `resolveConfigSource(...)`; `managedOutputs` are the paths the injected `isManagedOutput` predicate accepts |

`readRoots` defaults to `["."]` (the whole temporary root). `limits` overrides individual limits
(`maxDepth`, `maxContributions`, `maxManifestBytes`, `maxTotalBytes`).

### Expected results

One of:

- `{ "status": "parsed", "manifest": { "version", "root", "extends": [{ "source" }], "sources" } }`
- `{ "status": "resolved", "root", "files": { <filename>: { "source", "layers", "operations" } }, "inputs": [{ "kind", "path" }] }`
  where each operation is `{ "op", "artifact", "declaredIn", "importChain", "set" }`
- lookups: `{ "status": "absent" | "native" | "resolved", "trace": [{ "directory", "physical", "configSrc", "root" }], ... }`.
  A native result adds `path` and `directory`. A resolved one adds `filename`, `directory`, `declaredIn`,
  `source`, `layers`, `operations` and `managedOutputs`.
- `{ "error": { "code", "path"?, "chain"? } }`

**Comparison projects the actual result onto the keys present in `expected`**, recursively through
objects. Arrays are compared exactly, element by element, with elements projected the same way.
A fixture therefore states only what it is about: an error fixture may give just `code`. Expected
values never contain absolute paths, inode numbers or digests, so the corpus is portable.

## Adding a fixture

1. Pick the group, and name the directory after the rule (`cycle-indirect`, not `test-17`).
2. Write the smallest `fs/` tree that exercises the rule, and state the rule in `description`.
3. Run all three runners. A new fixture that passes everywhere on its first run is suspicious:
   temporarily corrupt the expected value and confirm that all three fail.
4. If the rule is a new decision rather than a test of an existing one, record it in an ADR and
   SPEC.md.

Fixtures MUST NOT rely on network access, wall-clock time, file mode bits, or file timestamps.
