# ConfigSrc roadmap

Follows handover §16 / RFC-C §11: **prove value before standardizing.** Each milestone has a gate.
A milestone is done when its gate is met with reproducible evidence in [STATUS.md](STATUS.md), not
when its code exists. Effort figures in RFC-C are rough guesses, not commitments.

C0–C7 serve the projects' side of the [north star](VISION.md#north-star), the spec, which has its own goal
and measure: the tool families and ecosystems a project can point at from one `.config-src`. The
distributions track (D0–D5, below) serves the maintainers' side. Reaching a second ecosystem (an
adapter for Ruff, rustfmt or golangci-lint) counts towards the projects' side on its own, without a JavaScript
distribution needing it (📝 proposal; not yet a milestone).

| | Milestone | Gate | State |
|---|---|---|---|
| **C0** | Manifest parser, read-only resolver, `extends`, `sources`, traces and errors, golden fixtures | Deterministic; missing, cycles, boundaries and security fail closed; no engine semantics | ✅ Done (Linux) |
| **C1** | ESLint adapter; safe plan/sync/check/clean; state and recovery; real `@voxpelli/eslint-config` proof | Real flat-config equivalence; no unwanted writes; CLI + LSP smoke | ✅ Done, except a real editor GUI |
| **C1.5** | Hardening found during C0/C1 (below) | macOS + Windows CI green; editor GUI smoke | ⬜ Next |
| **C2** | `defaults`, `sets`, edge selection, nested set imports, `layers`; a derived ESLint case | Full core corpus; `noStyle` removes upstream and downstream style; explicit unsupported options; real native composition proof | ⬜ |
| **C3** | dprint, then additive ast-grep and TypeScript base adapters; npm/pnpm bindings; `@voxpelli/toolconfig` | Portable installs, explicit runtime and topology, verified owner ledger, no unsafe fixes, rollback | 🟡 Early: dprint, ast-grep and tsconfig adapters and three native distributions with generated ledgers exist; npm/pnpm bindings, `@voxpelli/toolconfig` and rollback do not |
| **C4** | Canary, full LSP/editor and non-JS tool tests, compatibility modes | CLI, API and LSP report the same effective policy; reproducible setup; selective materialization | ⬜ |
| **C5** | Optional native-discovery pilot in a **willing** upstream | Same conformance and outputs; safely retire one managed family and roll back | ⬜ Needs approval and an upstream partner |
| **C6** | Second independent core, community proposal, shared test corpus | Evidence-backed minimal ask; grammar decisions settled with implementers | 🟡 Early: Go and Rust cores already pass the corpus |
| **C7** | Native execution profile and release policy | Residual gaps resolved; semver; maintainers approve | ⬜ |

## Distributions track (D0–D5)

Toward the maintainers' side of the [north star](VISION.md#north-star), converting an existing policy to
general engines: when the policy is built, each rule leaves ESLint only with evidence that it
reports nothing ESLint would not (except accepted improvements) and that every case it misses is
written down ([ADR 0023](docs/adr/0023-north-star.md)). The same rule holds as for C0–C7: a
milestone is done when its gate is met with evidence. The counts live in the generated ledgers
and in [STATUS.md](STATUS.md).

| | Milestone | Gate | State |
|---|---|---|---|
| **D0** | neostandard-native: ports measured exact on fixtures and real code; rule tests; parenthesis sweep | Every shipped port agrees on the measured corpora; every known difference recorded and re-checked | ✅ Done (2026-12-17) |
| **D1** | **Zero over-reports on independent corpora**: fix or demote the ports of the 15 rules that over-reported on ESLint's own tests | `upstream-gaps.yml` has no `over`; `rule-divergences.yml` has no `port over-reports`; the ports' rule tests gain each fixed snippet | ✅ Gate met (2026-12-22): 13 rules fixed, none demoted; the other 2 (eqeqeq, no-unneeded-ternary) are one report on another line, now counted as `line`, not over-reports, which the maintainer may still rule on; misses 185 → 192 (accessor-pairs no longer compares computed keys) ([ADR 0020](docs/adr/0020-shared-shadow-guard-and-port-performance.md) note) |
| **D2** | An oracle for every port: the tests of eslint-plugin-n, eslint-plugin-promise and ESLint Stylistic, read like ESLint's; a comment-insertion sweep and a shadowing sweep | Every port checked against a corpus its authors did not write; D1's gate holds on each | ✅ Gate met for neostandard-native (2026-12-22): the tests of eslint-plugin-n, eslint-plugin-promise and ESLint Stylistic are read (1,558 snippets): no over-reports after one fix (`@stylistic/no-extra-parens`: an `in` in a for head, `export default (function () {}).foo`); 5 misses (`n/no-path-concat`); the 12 Stylistic ports, which check dprint output, are compared on dprint-formatted snippets and agree on all 1,433 (ESLint still reports 119). Shadowing sweep done (no-control-regex and n/no-exports-assign gained the guard). Comment sweep done: 24,651 variants with a block or a line comment. 79 over-reports in 8 ports (on the ports before it) fixed; 17 left, all from a tree-sitter defect (U18: a line break after `let`, `static`, `get`, `set` or `await`), recorded as `engine defect`; 184 misses and 139 one-report-on-another-line differences in 28 ports recorded with counts (`comment-gaps.yml`). voxpelli-nostyle-native's own two `object-shorthand` ports have the sweeps but no upstream corpus under their options |
| **D3** | Scope and control flow: the spike ([experiment](native/experiments/scope/README.md)) owns the rules it is exact on, starting with `prefer-const`, `no-redeclare`, `no-use-before-define` | Exact on every corpus, inside the stress budget; the shadow guards could then ask the scope model | 🔶 `neostandard/scope.js` owns `prefer-const`, `no-redeclare`, `no-use-before-define`, `no-const-assign`, `no-class-assign` and `no-func-assign` in neostandard-native (no more until the owner decision; tsc candidates are measured first). `neostandard/tsc.js` took `no-this-before-super`, the one tsc candidate exact on every corpus (ADR 0025) ([ADR 0024](docs/adr/0024-scope-owner.md), maintainer confirmation open): exact on every corpus, ESLint's own tests and both sweeps included (three defects fixed on the way), every stress shape under 0.2 s; one evidence runner for it and the tsc `no-undef` owner (`tools/owner-evidence.js`). Control flow built since, with `no-unused-vars`, `no-unmodified-loop-condition`, `no-import-assign` and `no-obj-calls`: seven scope candidates and one tsc candidate, exact on every corpus, off by default until decisions 4 and 5 ([ADR 0026](docs/adr/0026-owner-candidates-off-by-default.md)). Both owners read `global` comments with `--comment-globals`, exact on its own row and off by default (decision 10). All four regular-expression rules are exact, at column, in an [experiment](native/experiments/regex/README.md) that reuses the scope owner's tracker; not built in (decision 12). So are the six syntax and text rules, in [another](native/experiments/syntax/README.md) (decision 13). Next: the shadow guards |
| **D4** | The platform: a command per distribution (one run, one report), autofix where the engine has it, editor feedback, TypeScript files | No regression in any of the four for a consumer who switches (VISION guardrail 4) | ⬜ |
| **D5** | voxpelli-native towards parity: a method for the 325 unicorn rules that is not porting by hand, measured before it is chosen | A plan with a measured pilot | ⬜ No plan yet |

The north-star metric is reached for a distribution when its consumers' ESLint enforces 0 rules
and every guardrail holds. ESLint stays in the maintainers' checks after that, as the referee.

**Out of budget:** CI does not run `native/`. Rule tests, the parenthesis sweep and the upstream
check run locally. Bringing them into CI belongs with C1.5.

## Next: C1.5 hardening (proposed)

1. CI matrix on macOS and Windows for the JS suites, and on macOS for Go and Rust. Windows needs
   symlink privileges for 6 fixtures; the runner reports them as skipped.
2. Editor GUI smoke: VS Code with the ESLint extension, opened on the demo project, under workspace
   trust. Record what is manual.
3. ~~A `configsrc check --json` contract for CI annotations.~~ Done: `configsrc-check/1`
   ([ADR 0017](docs/adr/0017-check-json-contract.md), [docs/check-json.md](docs/check-json.md)).
4. Decide the open questions below with at least one other implementer. SPEC draft 0.3 closed
   the discovery-interface gap and narrowed format evolution and native managed-output
   verification; the tool side of a delegation stays open, since no tool reads `.config-src`
   natively (SPEC §11).

## C2 entry criteria

- At least one real derived distribution needs selection: a "no style" variant of
  `@voxpelli/eslint-config`, built with today's factory options. Without that need, C2 is not
  started.
- An ESLint layering strategy (an ordered flat-config array import) proven against the real
  engine: plugin identity, `files`/`ignores` scoping and working directory, before the grammar is
  extended.
- If layers cannot be supported reliably in at least two engines, freeze the direct-source core and
  incubate layers separately (handover §16).

### Evidence so far (verified, not yet a gate decision)

The native distributions already compose across four engines, each with its own native mechanism
and no ConfigSrc grammar: ESLint's flat-config cascade, dprint `extends`, tsconfig `extends`, and
ast-grep rule rebinding through `utilDirs` (ADR 0013). The two voxpelli layers inherit, alter and
add rules in all four, and `native/tools/distribution-check.js` runs each engine on the result.
That satisfies the "at least two engines" condition for layering as a mechanism.

The layer is now produced by a generic generator, `native/tools/layer.js` (ADR 0014): a layer
descriptor and its evidence in; per-engine configs and a ledger out. All the layering lives on the
producer side, and consumers need nothing beyond `extends`. A second layer,
voxpelli-nostyle-native, came out of the same generator with one new descriptor field, the
upstream's arguments (ADR 0016), and voxpelli-native now layers over it (ADR 0018). That is three
distributions' evidence against a `layers` key.

**Reading against the C2 entry criteria.** The first criterion asks for a real derived
distribution that *needs selection*. voxpelli-nostyle-native is that "no style" variant, and it
needed none: it is a separate distribution, chosen by which manifest a project extends. It did
show weak demand for **`remove`**. It must not inherit the base's `dprint.json`, and a manifest
cannot drop an inherited output, so it lists its own outputs and runs the base's ast-grep ports
by path. Splitting the base into a core manifest plus a full one would also work with today's
grammar (ADR 0016). So far, the evidence does not justify starting C2.

**A layer over a layer, done ([ADR 0018](docs/adr/0018-layer-over-a-layer.md)).** voxpelli-native
is now a layer over voxpelli-nostyle-native: in every sampled `.js`, `.cjs` and `.mjs` path,
`voxpelli()` is `voxpelli({ noStyle: true })` plus 52 style rules, with nothing set differently. One copy of the `object-shorthand` ports serves both,
which answers the port-sharing question by restacking. The generator lets the nearest ancestor
that enables a rule govern its ports, and voxpelli ends with two parents (ConfigSrc and tsc
through the no-style layer, dprint through neostandard-native). None of it needed a `layers`
key. Still open:
- measuring `.jsx`, so that file kind can be handed off at all (ADR 0016 keeps it in ESLint);
- a fourth level, chained rebinds, and formatted ports outside the root: the generator refuses
  each until something needs it.

**ast-grep's own rule tests: done for every shipped port (2026-12-16).** Each port has
`<distribution>/rule-tests/<rule directory>-test.yml` (ast-grep's `valid`/`invalid` format; 1,401
cases), and `native/tools/rule-tests.js` checks every case against ESLint: an `invalid` case must
be reported on the same lines by ESLint and the ports, a `valid` case by neither. Lines and counts
are compared, not columns. Differences the tests found are kept in
`<distribution>/rule-divergences.yml` (52 today: 12 open misses, 39 engine defects and
1 accepted; the first 24 found were fixed or accepted the same day) with both counts and a verdict, and the check
fails when a count changes. Both run in `npm run check` in `native/`, which CI does not run (local
only). The parenthesis sweep (`rule-tests.js --parens`) found 920 disagreements across 50 ports; all
were fixed and it now agrees on 9,066 of 9,066 variants. The comment sweep (`--comments`: a block or a
line comment between two tokens, formatted ports' variants run through dprint) measured, on the
ports as they were before it, 79 over-reports in 8 ports, 676 misses and 119 `line` differences in
24,549 variants. The over-reports were fixed (a comment counted as a child by `nthChild`, text tests
that allowed whitespace only, a comment regex that could span code), with most of the misses: 184
misses and 139 `line` differences in 28 ports remain, counted per port in `comment-gaps.yml`, a
ratchet that fails when a count changes. 17 variants still over-report: a line comment right after
`let`, `static`, `get`, `set` or `await`, where tree-sitter ends the statement (UPSTREAM.md U18);
they are recorded as `engine defect` in the divergence registry. ESLint's own tests for the 71 core rules
(`native/tools/upstream-tests.js`) then found over-reports on 46 snippets in 15 rules, and misses on 185, which
the rule tests written next to the ports had not; in milestone D1, 13 of the 15 rules were fixed and the other 2 reclassified as `line` (misses now 187): see the distributions track below. Not done: the 12 open misses
(each a gap its port's note states; kept recorded by the maintainer's decision, ADR 0020
note), the 39 tree-sitter engine defects (U16 and U18, closable only upstream; U18's 17 are over-reports), cases for `formatted` ports that are not dprint output, and testing
inherited ports under a layer's own options. Snapshots are not used: they would pin the ports'
own columns, which nothing compares with ESLint. ast-grep's agent skill advises always setting
`stopBy: end` on relational rules; the shipped ports keep the default `neighbor` in 1,269 of
1,633 relational rules, as ESLint's rules mostly test a direct parent or child. It also notes
that in TypeScript `function $F($$$)` without a body parses as `function_signature`, which bears
on the TypeScript question below.

## Open questions

| Question | Where | Proposed default |
|---|---|---|
| TOML 1.0 only, or 1.1 allowed? | ADR 0004 | "1.1-only syntax unspecified in v1" |
| Allow bare relative references (`policy/x.json`)? | ADR 0003 | No; loosen later if needed |
| Should a managed output count as "managed" by content hash alone, without an ownership record? Matters for tools that read `.config-src` natively | SPEC §5.1, §11, ADR 0005 | No; an ownership record is the evidence that the bytes were generated |
| Exit code for `UNSUPPORTED_COMPOSITION` (2) vs drift (1) | ADR 0007, ADR 0017 | Keep 2. Now pinned by `configsrc-check/1` (`status: "error"`); changing it needs a new contract version |
| Manifest name and `version` key | RFC-C §02 | Unchanged until C6 |
| ~~May tsc own rules in neostandard-native?~~ Decided for `no-undef` (ADR 0022): a checker filtered to the rule, exact on both corpora. Other rules: still the working default below. ADR 0010 §5 says no, because users would get every `checkJs` diagnostic. A distribution command could filter tsc's output to the codes mapped to rules, but users would still pay for type-checking | ADR 0010 §5, ADR 0021 | Measured ([experiment](native/experiments/tsc/README.md)): exact on three rarely firing rules, close on `no-unused-vars` (118 of 121 real findings by name) and, after a mapping fix, on `no-undef` in code (497 of 498 on `var`-free files; extras are JSDoc type names); partial or absent on the rest; 95% of its output unrelated on the real corpus. Still against: JSDoc errors share TS2304 with real findings, so ownership needs a position filter, and type-checking costs 33 s and up to 2.7 GB here. Working default (ADR 0021 note): tsc owns only in layers that already type-check; neostandard's share goes to the spike |
| Which globals should the native distributions declare? neostandard declares `globals.es2022`, `globals.node`, and `document`, `navigator` and `window`, a `standard` inheritance; neostandard#131 proposes an opt-out for the Node.js globals and removing the three browser ones; neostandard#130 proposes `globals.nodeBuiltin` for ES modules | ADR 0021, ADR 0022 | Today parity: the no-undef checker declares the 150 globals ESLint sees (neostandard's 143 plus ESLint's ES2022 builtins). Following the two issues would make `no-undef` stricter on browser and ESM code; the generated `globals.d.ts` is where that would change |
| How do ast-grep ports serve TypeScript files? Every port declares `language: JavaScript`, and neostandard's `ts: true` config swaps rules for `@typescript-eslint/` variants | ADR 0021, ADR 0016 | Measure one port on the corpus's 357 TypeScript sources before choosing between variants per port and another mechanism |

## Not planned

Package resolution in the core, downloads, executable providers, conditionals, parameters, globs,
merging native configuration, a universal rule format, new LSP methods, editor-specific plugins,
and a task runner (RFC-C §01).
