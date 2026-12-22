# Architecture decision records

Decisions made while implementing C0 and C1. Each one is a **bootstrap choice for an experimental
prototype**, not an approved change to RFC-C. Status values: *Accepted (prototype)*, *Proposed*,
*Superseded*.

| ADR | Decision | Status |
|---|---|---|
| [0001](0001-isolated-prototype-package.md) | Isolated `configsrc/` prototype package in this repository | Accepted (prototype) |
| [0002](0002-c0-feature-gate.md) | C0 rejects deferred vocabulary as `UNSUPPORTED_FEATURE` | Accepted (prototype) |
| [0003](0003-path-reference-rules.md) | References must start with `./` or `../` | Accepted (prototype) |
| [0004](0004-determinism-and-toml.md) | Code-point key order, explicit BOM handling, TOML 1.1 acceptance recorded | Accepted (prototype), open question |
| [0005](0005-eslint-adapter-stub.md) | ESLint adapter emits a policy-linted `eslint.config.mjs` re-export | Accepted (prototype) |
| [0006](0006-lock-and-journal.md) | Never-stolen lock, roll-forward journal, compare-before-mutate | Accepted (prototype) |
| [0007](0007-exit-codes-and-check.md) | Exit codes, `check` semantics, unknown filenames are warnings | Accepted (prototype) |
| [0008](0008-discovery-fails-closed.md) | Discovery expands the whole encountered manifest | Accepted (prototype) |
| [0009](0009-three-independent-cores.md) | JS, Go and Rust cores share one conformance corpus | Accepted (prototype) |
| [0010](0010-evidence-based-rule-ownership.md) | Post-ESLint distributions: a rule changes engine only on exact measured agreement; tsc owns nothing in neostandard-native | Accepted (experiment); §2 superseded and §5 reopened by 0021 |
| [0011](0011-adapters-for-non-eslint-engines.md) | dprint and tsconfig adapters extend; the ast-grep adapter reads and rebases `sgconfig.yml` | Accepted (experiment) |
| [0012](0012-layered-native-distributions.md) | Layers inherit ownership only with identical configuration; one directory per ast-grep port; tsc owns exact/covers rules in type-checking layers | Accepted (experiment) |
| [0013](0013-altering-inherited-ast-grep-rules.md) | A layer alters an inherited ast-grep rule by loading the base port through `utilDirs` and rebinding its id; no keys of our own in ast-grep files | Accepted (experiment) |
| [0014](0014-generic-layer-generator.md) | One generator for layers; rules leave ESLint only in file kinds the other engines read and where set uniformly; evidence records its inputs and stale evidence is refused | Accepted (experiment) |
| [0015](0015-cli-on-peowly.md) | The command line uses peowly and peowly-commands, with per-command flags and the template's top-level error handling; every error still exits 2 | Accepted (experiment) |
| [0016](0016-measured-file-kinds.md) | Ports, dprint and the ESLint off-block read only the measured file kinds; lockfiles are evidence inputs; the root shares the layer guards; a no-style sibling layer, which cannot extend the base without C2 `remove` | Accepted (experiment) |
| [0017](0017-check-json-contract.md) | `check --json` is a versioned contract (`configsrc-check/1`) with a closed JSON Schema; status follows the exit code; findings carry an action and a stable order | Accepted (experiment) |
| [0018](0018-layer-over-a-layer.md) | voxpelli-native layers over voxpelli-nostyle-native; the nearest ancestor that enables a rule governs which ports a layer inherits; one copy of the `object-shorthand` ports serves both; no `layers` key needed | Accepted (experiment) |
| [0019](0019-dprint-owns-core-layout-rules.md) | dprint may own a core (non-`@stylistic`) rule when every finding is a layout choice it makes and the formatted corpus has 0 findings; `curly` moves, `unicode-bom` waits for a corpus that has a BOM | Accepted (experiment) |
| [0020](0020-shared-shadow-guard-and-port-performance.md) | One shadow guard, copied into ports by a checked generator rather than shared through an experimental parameterized utility; cheap checks first in ports, held by a stress budget outside `npm test`; "exact" means exact on the measured corpus | Accepted (experiment) |
| [0021](0021-post-eslint-direction.md) | No all-in-one linter (oxlint, Biome) as an engine; tsc first, then our own scope spike; documented approximation replaces exactness (not yet built); voxpelli parity as a goal; a command per distribution; JavaScript and TypeScript first; split out later | Accepted (experiment) |
| [0022](0022-tsc-owns-no-undef.md) | A filtered TypeScript checker owns `no-undef` in neostandard-native, exact on both corpora, by maintainer decision; hard-to-replicate differences get an intent verdict (match, policy, improvement, defect, moot) | Accepted (experiment) |
| [0023](0023-north-star.md) | One north star: one line of policy, enforced by general engines proven against ESLint (zero over-reports on every corpus, misses written down), ESLint as the maintainers' referee; the format is the means, the distributions the destination; an independent oracle for every port | Decision 1 accepted; 2–5 proposed |
| [0024](0024-scope-owner.md) | Our own scope model (`neostandard/scope.js`, over TypeScript's parser) owns `prefer-const`, `no-redeclare` and `no-use-before-define` in neostandard-native, exact on every corpus including ESLint's own tests and both sweeps; no autofix, no suppression | Proposed; in effect, maintainer confirmation open |
| [0025](0025-tsc-owner-this-before-super.md) | The TypeScript owner (`neostandard/tsc.js`, was `no-undef.js`) also takes `no-this-before-super` in neostandard-native, exact on every corpus, on the order "tsc first"; one program serves both rules | Proposed; in effect, maintainer confirmation open |
| [0026](0026-owner-candidates-off-by-default.md) | Owners that are not ports carry `CANDIDATES`: rules built and measured through the shipped path but off by default, written apart in the evidence, which the ledger lists but does not own; turning one on was tried and reverted; first `no-unused-vars`, `no-unmodified-loop-condition`, `no-import-assign`, `no-obj-calls` and the three flow rules (scope, exact) and `no-dupe-args` (tsc, exact) | Proposed; in effect, maintainer confirmation open |
