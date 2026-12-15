# ConfigSrc manifest and resolution: draft specification (C0 subset)

**Draft 0.2.2 · experimental · 15 December 2026 · not a stable format**

## Status of this document

This document specifies what the prototype in this directory implements. It is derived from
RFC-C Alternative 2, Revision 3 (embedded in the implementation handover). Where the RFC left a
detail open, the choice made here is marked **[prototype decision]** and linked to its ADR.

The executable truth is the [conformance corpus](conformance/README.md): 52 fixtures that three
independent implementations (JavaScript, Go, Rust) pass. Where this text and a fixture disagree,
the fixture wins and this text has a bug.

Version 1 of the format is **not frozen**. The manifest name `.config-src` and `version = 1` are
provisional (RFC-C §02). Nothing here has been proposed to, or adopted by, any tool.

The key words MUST, MUST NOT, REQUIRED, SHOULD and MAY are used as in RFC 2119 when they appear
in capitals.

## Overview

A tool that reads a conventional configuration file, such as `eslint.config.js`, looks for it by
walking up from a directory. A `.config-src` manifest in the same directory can **delegate** that
filename to a native configuration file elsewhere: in a shared policy package, or in another
manifest's sources. ConfigSrc defines only that indirection. It never reads, merges or runs the
native configuration itself.

```toml
# ./.config-src
version = 1
root = true
extends = "./node_modules/@acme/policy/.config-src"

[sources]
"eslint.config.js" = "./eslint.local.js"
```

```toml
# ./node_modules/@acme/policy/.config-src
version = 1

[sources]
"eslint.config.js" = "./eslint.config.js"
"dprint.json" = "./dprint.json"
```

Resolving the project manifest yields one plan entry per filename. `dprint.json` resolves to the
policy's `dprint.json`. `eslint.config.js` resolves to `./eslint.local.js`, because a manifest's
own sources are applied after everything it extends. The policy's `eslint.config.js` stays in the
plan as an earlier, replaced operation, so `explain` can show where each choice came from.

### Terms

| Term | Meaning |
|---|---|
| **manifest** | A `.config-src` file (§2, §3). |
| **reference** | A relative path in a manifest, to another manifest (`extends`) or to an artifact (`sources`) (§3.2). |
| **artifact** | A native configuration file a reference points to. ConfigSrc checks that it exists; it never reads or runs it. |
| **filename key** | A conventional filename a tool looks for, such as `eslint.config.js` (§3.1). |
| **logical path** | A path as reached by following references, before symlinks are resolved. Used for resolution and reporting. |
| **canonical path** | The real path after symlinks are resolved. Used for identity (cycles) and access checks. |
| **read root** | A canonical directory that manifests and artifacts must lie within (§4.3). |
| **binding** | A directory outside the project root that the user explicitly trusts as a read root, typically an installed policy package. |
| **operation** | One `REPLACE` contributed by one manifest for one filename (§4.1). |
| **plan** | The result of expansion: the ordered operations, folded per filename, plus the inputs read (§4.5). |
| **candidates** | The filenames one native tool accepts in one directory, in the tool's own order (§5). |

## 1. Scope

In scope for this draft (milestone C0):

- `version`, `root`, `extends` (string, array of strings, array of `{ source }` tables), `sources`
- ordered expansion with provenance, replacement (`REPLACE`), cycle detection, access policy and
  resource limits
- filename-oriented discovery (`resolveConfigSource`)

Recognised but **not supported** in C0: `layers`, `defaults`, `sets`, and the `[[extends]]` fields
`include`, `add` and `remove`. A manifest using any of them MUST be rejected with
`UNSUPPORTED_FEATURE` ([ADR 0002](docs/adr/0002-c0-feature-gate.md)). Their semantics are defined
by RFC-C §03 and are scheduled for C2.

Out of scope permanently (RFC-C §01): package resolution, downloads, executable providers,
conditionals, parameters, glob/file-pattern selection, merging native configuration content, and
new LSP methods.

## 2. Encoding

1. A manifest MUST be valid UTF-8. Invalid UTF-8 MUST be rejected with `PARSE_ERROR`.
2. One leading U+FEFF byte order mark MUST be ignored. [prototype decision, ADR 0004]
3. The content MUST be a TOML document. Duplicate keys are TOML errors (`PARSE_ERROR`).
   The RFC names TOML 1.0. Whether TOML 1.1-only syntax is accepted is **unspecified** in this
   draft: all three reference parsers accept it ([ADR 0004](docs/adr/0004-determinism-and-toml.md)).
4. A manifest larger than the manifest size limit (§6) MUST be rejected with `LIMIT_EXCEEDED`
   before it is parsed.

## 3. Fields

| Field | Type | Rule |
|---|---|---|
| `version` | integer | REQUIRED. MUST be the integer `1`. Missing, other integers, floats (`1.0`) and strings (`"1"`): `UNSUPPORTED_VERSION`. |
| `root` | boolean | OPTIONAL, default `false`. Stops upward ConfigSrc discovery only (§5). Has no effect on imports. |
| `extends` | string \| array | OPTIONAL. One reference, an array of references, or an array of tables `{ source = "<reference>" }` (`[[extends]]`). Mixing strings and tables in one array is `PARSE_ERROR`. An empty array is valid. |
| `sources` | table | OPTIONAL. Filename key → one reference. An empty table is valid. |

Validation order: `version` → unknown fields (`PARSE_ERROR`) → deferred fields
(`UNSUPPORTED_FEATURE`) → `root` → `extends` → `sources`. The first failure is reported.

All three `extends` forms normalize to the same list of `{ source }` entries, in declared order.

### 3.1 Filename keys

A key in `sources` MUST be an exact, case-sensitive basename. It MUST NOT be empty, `.` or `..`, a
URI, or contain `/`, `\` or a control character. Violations: `INVALID_PATH`. Any other name is
accepted, including names no adapter knows (`.eslintrc.json`): the core does not know tool
families. A filename containing a dot must be quoted in TOML (`"eslint.config.js" = …`).

### 3.2 References

A reference MUST start with `./` or `../` and use `/` separators. It MUST NOT contain `\`, a
control character, a URI scheme, a drive letter, a UNC prefix, an empty segment, or a `.` segment
after the first. It MUST NOT end with `/`, `.` or `..`. Violations: `INVALID_PATH`.
[prototype decision, ADR 0003]

A reference is resolved against the **logical** directory of the declaring manifest: the path as
reached, before symlinks are resolved. `..` segments are allowed; containment is the access
policy's job (§4.3).

## 4. Expansion

### 4.1 Algorithm

`expand(M, chain)` for a manifest `M` reached through `chain`:

1. If `canonical(M)` is on the active stack: `CYCLE`. If the depth exceeds the limit:
   `LIMIT_EXCEEDED`.
2. Read, decode and validate `M` (§2, §3).
3. For each `extends` entry **in declared order**, check the reference against the access policy
   and run `expand(entry, chain + [M])`.
4. Then, for each `sources` key **in code point order**, emit
   `REPLACE(filename, artifact, declaredIn = M, importChain = chain + [M], set = null)`.
5. Pop `M` from the active stack.

Imports are expanded **before** the declaring manifest's own sources, so a manifest overrides what
it extends. A manifest reached along two paths (a diamond) is expanded once per path, and its
operations appear once per path: operations are **not** de-duplicated (RFC-C §03). Only a manifest
that is already on the active stack is a cycle.

### 4.2 Folding

The operation stream is folded per filename. The last `REPLACE` becomes `source`; earlier ones
remain in `operations` for `explain`. `layers` is always empty in C0.

### 4.3 Access policy

The resolver is given read roots: the project root, plus explicitly trusted binding directories
(`--allow-read`). The canonical (realpath) identity of every manifest and artifact MUST lie within a
canonical read root. Otherwise: `ACCESS_DENIED`. A missing target is `MISSING_REFERENCE`; a
symlink loop is `CYCLE`. An artifact MUST be a regular file. Artifacts are never read or executed
by the core.

### 4.4 Determinism

Every map iteration uses Unicode code point order. `inputs` lists every manifest and artifact in
first-use order; manifests carry `sha256:<hex>` of their bytes. Equal filesystem input MUST give
an equal plan: the same operations in the same order, the same folded files and the same inputs
in the same order. The conformance corpus checks this by comparing the three implementations'
results as data. A canonical **byte** serialization of a plan is not specified in this draft.

### 4.5 Plan

The plan is the data model that `resolve`, `explain` and the conformance corpus expose. Paths are
absolute logical paths unless noted.

| Object | Fields |
|---|---|
| plan | `manifestPath`; `root` (the root manifest's flag); `operations` (the complete ordered stream); `files` (filename → file plan); `inputs` |
| operation | `op` (`"REPLACE"`); `filename`; `artifact`; `canonicalArtifact` (for audit and access checks only); `declaredIn`; `importChain` (manifest paths, root first, declaring manifest last); `set` (`null` before C2) |
| file plan | `filename`; `source` (the operation in effect, or `null`); `layers` (empty before C2); `operations` (every operation for this filename, in order, replaced ones included) |
| input | `kind` (`"manifest"` or `"artifact"`); `path`; `canonicalPath`; `sha256` (manifests only) |

A tool or ponyfill MAY render paths relative to the project root for display or storage, as the
reference CLI does.

## 5. Discovery

`resolveConfigSource({ directory, boundary, filename, candidates, accessPolicy })`:

1. Walk from `directory` up to `boundary`, inclusive. Both MUST be absolute, and `directory` MUST be
   inside `boundary`; otherwise `INVALID_PATH`, not an empty result.
2. At each directory, record which native `candidates` physically exist. Unless an earlier
   `root = true` stopped ConfigSrc lookup, consult `.config-src`. It is **fully** expanded; any
   error fails the lookup ([ADR 0008](docs/adr/0008-discovery-fails-closed.md)).
3. Decide for the directory:
   - more than one candidate alias mapped in the manifest → `CONFIG_CONFLICT`
   - a mapped candidate **and** a physical candidate → `CONFIG_CONFLICT`, unless every physical
     candidate is a verified managed output (`isManagedOutput`) → the delegation wins
   - only physical → `native` result
   - only mapped → `resolved` result
   - neither → continue upwards
4. If the consulted manifest declared `root = true`, stop consulting `.config-src` in ancestors, but
   keep looking for physical candidates.
5. If the walk ends with nothing: `absent`.

The nearest decision wins: a directory with a native file or a delegation ends the walk, and
nothing is merged across directories. Absent and error are distinct outcomes. A trace
(`directory`, `physical`, `configSrc` ∈ {`not-consulted`, `absent`, `no-mapping`, `mapped`},
`root`) is returned for every visited directory.

A `native` result adds `path` and `directory`. A `resolved` result adds `filename`, `directory`,
`declaredIn`, `source`, `layers`, `operations` and `managedOutputs`.

## 6. Limits

Limits are implementation settings, not semantics. The defaults are: depth 64 (root included),
10,000 operations, 1 MiB per manifest, 16 MiB total per expansion. Exceeding one gives
`LIMIT_EXCEEDED`.

## 7. Errors

Every error carries a `code`, a message, and where applicable the logical `path`, the import
`chain` (outermost first) and remediation text. Codes are stable: fixtures depend on them, so a
change needs an ADR and a fixture update.

| Code | Raised by | Meaning |
|---|---|---|
| `PARSE_ERROR` | core | Not UTF-8, not TOML, an unknown field or a wrong type |
| `UNSUPPORTED_VERSION` | core | `version` is missing or is not the integer `1` |
| `UNSUPPORTED_FEATURE` | core | A field deferred to C2 is present |
| `INVALID_PATH` | core | A filename key, reference or lookup directory violates §3.1, §3.2 or §5 |
| `ACCESS_DENIED` | core | A manifest or artifact lies outside every read root |
| `MISSING_REFERENCE` | core | A referenced manifest or artifact does not exist |
| `CYCLE` | core | A manifest imports itself, directly or not, or a symlink loops |
| `LIMIT_EXCEEDED` | core | A limit in §6 was exceeded |
| `CONFIG_CONFLICT` | core | One directory gives a tool two answers (§5) |
| `IO_ERROR` | core, ponyfill | Any other filesystem failure; in the ponyfill also a lock held by another process |
| `UNSUPPORTED_COMPOSITION` | ponyfill | An adapter cannot render this plan (for example layers, or an unsupported artifact type) |
| `INVALID_STATE` | ponyfill | The state file is invalid, or a path the ponyfill manages holds something it will not replace |
| `UNMANAGED_OUTPUT` | ponyfill | An output path holds a file the ponyfill does not own (a conflict, never overwritten) |
| `DIRTY_OUTPUT` | ponyfill | An owned output was edited by hand, so it is kept |
| `STALE_PLAN` | ponyfill | `check`: the outputs on disk do not match the current plan (something to create, update or retire) |
| `RECOVERY_REQUIRED` | ponyfill | An interrupted write left a state that cannot be rolled forward safely |
| `UNKNOWN_SET`, `INVALID_SELECTION`, `SET_CONSTRAINT` | reserved | For C2 sets |

## 8. Ponyfill (informative)

The materialization contract (commands, state file, journal and exit codes) belongs to the
reference ponyfill, not to the format. It is described in [README.md](README.md) and ADRs
[0005](docs/adr/0005-eslint-adapter-stub.md)–[0007](docs/adr/0007-exit-codes-and-check.md).

Until tools read `.config-src` themselves, the ponyfill writes a small generated file that the
unmodified tool finds. Each adapter claims a family of filenames and renders one output:

| Adapter | Claims | Writes | Renders | Decision |
|---|---|---|---|---|
| ESLint (flat) | `eslint.config.{js,mjs,cjs,ts,mts,cts}` | `eslint.config.mjs` | A re-export of the artifact | [ADR 0005](docs/adr/0005-eslint-adapter-stub.md) |
| dprint | `dprint.json`, `dprint.jsonc`, `.dprint.json`, `.dprint.jsonc` | `dprint.json` | `{ "extends": … }` | [ADR 0011](docs/adr/0011-adapters-for-non-eslint-engines.md) |
| TypeScript | `tsconfig.json` | `tsconfig.json` | `{ "extends": … }` | [ADR 0011](docs/adr/0011-adapters-for-non-eslint-engines.md) |
| ast-grep | `sgconfig.yml`, `sgconfig.yaml` | `sgconfig.yml` | The artifact's `ruleDirs` and `utilDirs`, rebased; any other key is refused | [ADR 0011](docs/adr/0011-adapters-for-non-eslint-engines.md) |

An adapter's output depends only on the plan and, for ast-grep, on the artifact's content; no
adapter executes the artifact. Every adapter rejects layers in C0 (`UNSUPPORTED_COMPOSITION`).

## 9. Conformance

An implementation of the read-only core conforms to this draft when it passes every fixture in
the [conformance corpus](conformance/README.md) that its platform can run. A fixture that requires
a capability the platform lacks (currently only symlinks) MUST be reported as skipped, not passed.
The JavaScript, Go and Rust implementations in this directory each pass all 52 fixtures.

Conformance includes §4.3: artifact contents are never read or executed. In addition, resolution
neither accesses the network nor writes to the filesystem. Each implementation checks this
statically: JavaScript and Rust scan their sources for network, process and write APIs; Go parses
its sources for those imports and calls and lists its transitive imports. Rust also pins its
dependencies to two reviewed crates.

## 10. Security considerations

- **No code execution.** Resolution reads manifests only; artifacts are checked for existence
  and type. A fixture asserts that a malicious artifact is never run.
- **Explicit trust.** Nothing outside the project root is read unless the user names it as a
  binding. Containment is checked on canonical paths, so symlinks cannot escape a read root.
- **Bounded work.** Depth, operation count and bytes are limited (§6), and cycles are detected on
  canonical identity, so a hostile manifest graph cannot exhaust resources.
- **Fail closed.** A broken manifest fails discovery instead of being skipped, so an error never
  silently changes which configuration a tool uses (ADR 0008).
- **Writes are the ponyfill's.** The core never writes. The ponyfill writes only outputs it can
  prove it owns, never follows a symlinked destination and recovers interrupted writes
  (ADRs 0005–0007).

## 11. Open issues

The first four are needed before a fourth implementation, or a tool reading `.config-src`
natively, could interoperate from this text alone. Each is a gap in the specification, not in
the implementations, which agree on the fixtures.

- **Managed outputs.** §5 lets a delegation win over a physical file that is a "verified managed
  output" (`isManagedOutput`), but does not define verification: the reference implementation
  asks the ponyfill's state file. Whether a content digest alone can suffice is open.
- **The tool side of a delegation.** This draft says which artifact a filename resolves to, not
  how a tool treats it: whether paths and globs inside the artifact are relative to the artifact
  or to the project, and which working directory the tool assumes. The ponyfill's generated files
  sidestep it, and engines differ (a tsconfig's `include` is relative to the file that sets it).
- **Evolving the format.** An unknown field is `PARSE_ERROR`, and discovery fails closed, so a
  manifest that uses a field added later breaks every older reader that reaches it. That is safe
  but strict; how `version` changes, and whether any field may be ignored, is unspecified.
- **The discovery interface.** The roles of `filename` and `candidates`, the shape of the access
  policy and the trace's field types are fixed by the fixtures, not stated here.
- TOML 1.1-only syntax: accept or reject (§2).
- A canonical byte serialization of plans, if tools need to exchange them (§4.4).
- Semantics of `layers`, `defaults`, `sets` and the `[[extends]]` fields `include`, `add` and
  `remove` (C2).
- The final manifest name and version (RFC-C §02).

## Appendix A. Changes

- **0.2.2 (15 December 2026):** fixtures for the total-bytes limit (§6) and for validation
  order (§3), each with a mutation check; §9's no-network, no-write claim is now tested in all
  three implementations. No normative rule changed.
- **0.2.1 (15 December 2026):** four open issues found in review (§11). §9 says which no-network,
  no-write claims are tested. A 50th fixture pins code point order for keys above U+FFFF, where
  UTF-16 order differs. No normative rule changed.
- **0.2 (15 December 2026):** added the overview, example, terms, the plan data model (§4.5),
  conformance (§9), security considerations (§10), open issues (§11) and the error and adapter
  tables. §4.4 now requires equal plans rather than byte-identical serializations, which no
  test checked. No normative rule changed.
- **0.1:** first draft, C0 subset.
