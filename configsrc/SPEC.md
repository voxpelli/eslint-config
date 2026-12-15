# ConfigSrc manifest and resolution: draft specification (C0 subset)

**Draft 0.1 · experimental · 15 December 2026 · not a stable format**

This document specifies what the prototype in this directory implements. It is derived from
RFC-C Alternative 2, Revision 3 (embedded in the implementation handover). Where the RFC left a
detail open, the choice made here is marked **[prototype decision]** and linked to its ADR.
Executable truth is the [conformance corpus](conformance/README.md). Where this text and a fixture
disagree, the fixture wins and this text has a bug.

Version 1 of the format is **not frozen**. The manifest name `.config-src` and `version = 1` are
provisional (RFC-C §02).

The key words MUST, MUST NOT, SHOULD and MAY are used as in RFC 2119.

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

### 3.1 Filename keys

A key in `sources` MUST be an exact, case-sensitive basename. It MUST NOT be empty, `.` or `..`, a URI,
or contain `/`, `\` or a control character. Violations: `INVALID_PATH`. Any other name is accepted, including
names no adapter knows (`.eslintrc.json`): the core does not know tool families.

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
it extends. Diamonds expand once per path. Operations are **not** de-duplicated (RFC-C §03).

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
byte-identical serialized plans in every conforming implementation.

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

Absent and error are distinct outcomes. A trace (`directory`, `physical`, `configSrc` ∈
{`not-consulted`, `absent`, `no-mapping`, `mapped`}, `root`) is returned for every visited directory.

## 6. Limits

Limits are implementation settings, not semantics. The defaults are: depth 64 (root included),
10,000 operations, 1 MiB per manifest, 16 MiB total per expansion. Exceeding one gives
`LIMIT_EXCEEDED`.

## 7. Errors

Every error carries a `code`, a message, and where applicable the logical `path`, the import
`chain` (outermost first) and remediation text. Codes used by C0: `PARSE_ERROR`,
`UNSUPPORTED_VERSION`, `UNSUPPORTED_FEATURE`, `INVALID_PATH`, `ACCESS_DENIED`, `MISSING_REFERENCE`,
`CYCLE`, `LIMIT_EXCEEDED`, `CONFIG_CONFLICT`, `IO_ERROR`. The ponyfill adds
`UNSUPPORTED_COMPOSITION`, `INVALID_STATE`, `UNMANAGED_OUTPUT`, `DIRTY_OUTPUT`, `STALE_PLAN` and
`RECOVERY_REQUIRED`. `UNKNOWN_SET`, `INVALID_SELECTION` and `SET_CONSTRAINT` are reserved for C2.

## 8. Ponyfill (informative)

The materialization contract (commands, state file, journal and exit codes) belongs to the
reference ponyfill, not to the format. It is described in [README.md](README.md) and ADRs
[0005](docs/adr/0005-eslint-adapter-stub.md)–[0007](docs/adr/0007-exit-codes-and-check.md).
