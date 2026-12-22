# ConfigSrc: implementation status

**Last verified: 2026-12-22** · branch `claude/blissful-hopper-4yf5c5` · base commit `c3dd1a6`
(`@voxpelli/eslint-config` 25.1.0).

Everything here is an **unreleased, experimental prototype**. Nothing has been published, no
upstream project has been contacted, and no upstream support for `.config-src` exists. The format
(`.config-src`, `version = 1`) is provisional ([SPEC.md](SPEC.md)).

Legend: ✅ verified by an automated test listed below · 🧪 implemented, experimental · 📝 proposal
only, not applied · ⛔ blocked or not supported · ⬜ not started

## Open decisions for the maintainer

Choices made in the maintainer's absence, each in effect and reversible. Each waits for a yes or a no:

1. **The `line` class.** A report moved to another line, with the other reports the same, is not
   counted as an over-report: 2 snippets of ESLint's tests and 139 comment-sweep variants
   ([ADR 0020](docs/adr/0020-shared-shadow-guard-and-port-performance.md) notes).
2. **U18 over-reports recorded, not fixed.** 17 comment-sweep variants make ports report what ESLint
   does not, because tree-sitter ends a statement at a line break after `let`, `static`, `get`,
   `set` or `await` ([UPSTREAM.md](UPSTREAM.md) U18). They are `engine defect` entries in
   `rule-divergences.yml`, and ESLint's rules still move. The D1 gate ("no `port over-reports`")
   does not count them.
3. **accessor-pairs' trade.** Computed and numeric keys are not compared, which costs 13 misses
   and avoids over-reports (ADR 0020 note).
4. **The scope owner** ([ADR 0024](docs/adr/0024-scope-owner.md)), and its candidates
   ([ADR 0026](docs/adr/0026-owner-candidates-off-by-default.md)).
   - **Owned without a yes:** `prefer-const`, `no-redeclare`, `no-use-before-define`,
     `no-const-assign`, `no-class-assign` and `no-func-assign` left ESLint for
     `neostandard/scope.js` on the D3 plan, without the explicit yes that `no-undef` had. It has
     no autofix and no suppression comment (`--rules` leaves a rule out, for a project that keeps
     it in ESLint). It is not a general engine: its rules are ported from ESLint's source, so the
     question is whether it stays as an owner or is the spike that shows what a general engine
     must provide.
   - **Built since, off by default (2026-12-22):** thirteen candidates, exact on every corpus through
     the shipped path (`evidence/scope.json`), and at line, column and message against ESLint
     over 81,945 files and 203,276 findings of all nineteen rules (`experiments/scope/columns.mjs`):
     - `no-unused-vars`, ported onto the same model: real code 121 of 121, and ESLint's tests
       with their parenthesis and comment variants. The tsc route for it is only close (36
       misses on ESLint's tests: self-updates and self-calls, which need reads and writes per
       reference, which this model has).
     - `no-unreachable`, `no-fallthrough` and `array-callback-return`, from the flow spike's
       reachability pass, moved to `neostandard/scope/flow.js` and run by the same command
       (not a third owner): real 0, 39 and 7, and ESLint's tests with their variants.
       It runs only when one of them is asked for, so the default run's time and unchecked
       files do not change; when it runs, it overflows the stack earlier: from about 830 nested
       function declarations, where the model alone reaches about 930 (measured 2026-12-22, a
       file reported as unchecked either way).
     - `no-unmodified-loop-condition`, ported onto the model: real 35 of 35. ESLint resolves
       references to configured globals (`while (process)` is reported), so the owner reads
       neostandard's globals from `globals.d.ts`, the list the TypeScript owner's `no-undef`
       already measures.
     - `no-import-assign`, ported onto the model, with where ESLint reports (the write, not the
       identifier) and its destructuring targets, which TypeScript's literals do not mark: real
       0, its own fixture 26, ESLint's tests 59 and their variants. Measuring it found U22 below.
     - `no-obj-calls`, with the part of eslint-utils' `ReferenceTracker` it uses: calls and `new`
       of `Math`, `JSON` and the other global objects, through `globalThis`, `window` and `global`,
       aliases, destructuring and defaults; a call is reported once for each way a global reaches
       it, as ESLint does. Real 0, its own fixture 23, ESLint's tests 76 and their variants.
       TypeScript's route for it stays partial (see the filtered tsc experiment).
     - `no-dupe-keys`, `no-dupe-class-members`, `no-loss-of-precision`, `no-unexpected-multiline`,
       `no-irregular-whitespace` and `unicode-bom`, in `neostandard/scope/syntax.js`: they read the
       tree and TypeScript's scanner, not the model (decision 13). Real 2 (both
       `no-unexpected-multiline`), and ESLint's tests with their variants.
     They run only when `--rules` names them, the evidence writes them apart and the ledger lists
     them but leaves them with ESLint. Neither layer would take them on a yes: voxpelli-nostyle
     does not run the base's owners and sets `no-unused-vars` differently (`args: 'all'`,
     `argsIgnorePattern: '^_'`).
   - **tsc for the six:** two of them, `no-const-assign` (tsc exact) and `no-class-assign` (tsc
     covers), had tsc candidates, against the order "tsc first": scope took them because tsc's
     were not filtered to ESLint's reports yet. Measured since
     ([filtered tsc](native/experiments/tsc/README.md)): tsc is exact for `no-const-assign`, but
     over-reports `no-class-assign` and misses 17 real `no-func-assign` findings (in JavaScript it
     takes some functions as classes or as namespaces). For control flow it is far off in
     meaning (`no-unreachable`, `no-fallthrough`, `constructor-super`): TypeScript evaluates
     `if (true)`, ESLint does not.

5. **`no-this-before-super` through tsc** ([ADR 0025](docs/adr/0025-tsc-owner-this-before-super.md)).
   It left ESLint on the standing order "tsc first", without a yes for this rule. The owner file
   was renamed to `neostandard/tsc.js`, which now reports both rules from one program. Both
   owners that are not ports leave a file of about 1,000 nested functions unchecked (exit 2),
   where ESLint still lints it (UPSTREAM U19), and also a file with a member name TypeScript's
   parser misreads (`o.⏎f in x`, UPSTREAM U22: before this guard, `no-undef` reported `f` on such
   valid code; 10 of 69,150 measured files, all comment-sweep variants). The owners' evidence now
   fails on a file ESLint parses where TypeScript reports a parse diagnostic other than the
   harmless sloppy-mode ones (octal literals and escapes, a leading-zero decimal), and on a file
   left unchecked for any reason but this one, and `tsc.js` takes about 5 s on two 10,000-binding
   stress shapes where ESLint takes 1–2 s. **Built since, off by default:** `no-dupe-args` in
   `tsc.js` (TS2300 on a parameter, reported once per name at the parameter list, as ESLint
   does), exact on every corpus through the shipped path (real 1, ESLint's tests 10, 190 and 1,538
   variants). It is the owner's `CANDIDATES`, as `no-unused-vars` is the scope owner's. Every
   rule of the tsc spike was also run in the owner's own program (`noLib`, its globals file;
   `filtered.mjs --owner`): only `no-obj-calls` changes much, as it needs the lib's types.

6. **`n/process-exit-as-throw` does nothing under ESLint 10.** It is one of the 25 residual rules.
   It used to patch ESLint's code-path analysis so that code after `process.exit()` is
   unreachable; with all of neostandard on, a statement after `process.exit()` gets no
   `no-unreachable`, with or without it, while one after `return` in the same file does
   ([flow experiment](native/experiments/flow/README.md)): the rule is `meta.supported: false` with an
   empty visitor on ESLint 10 ([UPSTREAM.md](UPSTREAM.md) U9). It stays counted as a residual rule
   until the maintainer says whether to drop it (here, or upstream in neostandard).

Decided: **7. TypeScript's comments are the tsc owner's disables** (the maintainer, 2026-12-22).
`@ts-ignore`, `@ts-expect-error` and `@ts-nocheck` replace `eslint-disable` for the rules tsc owns,
as ADR 0022 records, and silence every diagnostic on the line or in the file, not only one rule's.
A distribution-check row pins it; the owner's evidence neutralizes them, as ESLint runs with
inline config off there. (Briefly reversed in 7687c51 as a "fix", then restored.)

8. **`no-useless-escape`: an approximate port whose only measured gap is a count per line?** Its ast-grep
   candidate (`native/neostandard/candidates/no-useless-escape.yml`) reports a regular-expression
   literal once, where ESLint reports each useless escape in it. Checked 2026-12-22 on the real
   corpus: ESLint reports 224 findings on 137 lines; the candidate reports every one of those 137
   lines and no other (142 findings, 0 extras). The 82 it does not count are second and later
   escapes on a line it already reports. Every corpus of the owner evidence, run since: fixtures
   47 against 44, ESLint's tests 42 against 38, 102 parenthesis and 312 comment variants against
   94 and 296; every line ESLint reports is a line it reports, but for 2 test snippets and their 4
   parenthesis variants, template literals with bare carriage-return line breaks, where ESLint
   counts one more line than ast-grep and the same finding lands a line apart (decision 1's
   `line` class). Shipping it would add one rule to whichever row of the table below applies, under "close enough, documented"; it stays a candidate until the maintainer
   says whether line grain is enough for a port. The run: `experiments/useless-escape/measure.mjs`
   (`result.json`). A regexpp port reports each escape and is exact (decision 12), so a yes there
   makes this question moot.

9. **Candidates in the shipped owners** ([ADR 0026](docs/adr/0026-owner-candidates-off-by-default.md)).
   Fourteen rules are built into the two owners that are not ports and ship there, unused unless
   `--rules` names them, so that decisions 4 and 5 are each a small, already measured change.
   The alternative is to keep them in the experiments until a yes, measured there.
10. **`global` comments in the two owners: off by default, or on?** ESLint reads
    `/* global name */`, `name:writable` and `name:off`, and the owners did not: under them a project
    declares its globals in configuration (a consumer migration in
    [ADR 0022](docs/adr/0022-tsc-owns-no-undef.md)), and `/* global describe */ describe()` is a
    `no-undef` finding. Both owners now take `--comment-globals` (the `commentGlobals` option),
    off by default, which reads them for the owners' rules as ESLint does: `no-undef` takes the
    names they declare and reports the ones they turn off, and the scope rules resolve to them
    (`no-unused-vars` reports an unused one at its name in the comment, `no-redeclare` a name
    declared again in a later comment). Exact on every file of both owners' corpora that has a
    block comment containing `global`, ESLint run with inline config on and its suppressed
    findings counted (`tools/comment-globals-evidence.js`, `evidence/comment-globals.json`, which
    `npm run generate` requires fresh and exact): 659 files and 1,701 findings over nine rules, of
    which 510 files and 956 findings are independent of the option's own fixture
    (`fixtures/scope/comment-globals.js`; the other 149 files are its sweep variants). The
    distribution check pins both halves. Not covered: the ast-grep ports never read the comments,
    so `/* global foo */ foo = 1` is ESLint's `no-global-assign` finding (the comment declares a
    read-only global) and not the port's, with the option or without. The alternatives: on by default (closer to ESLint,
    but a comment then declares a name for the type checker's owner too), or taken out (the
    configuration is the one place).
11. **The U22 guard changes what both owners do on a valid file.** A member name TypeScript's
    parser misreads (`o.⏎f in x`, [UPSTREAM.md](UPSTREAM.md) U22) leaves that file unchecked: the
    owners report it and exit 2, where ESLint checks it. 10 files of 69,150 measured, none in real
    code. Added without a yes, because the alternative was reporting valid code
    ([ADR 0024](docs/adr/0024-scope-owner.md), [ADR 0025](docs/adr/0025-tsc-owner-this-before-super.md)).
12. **All four regular-expression rules are exact in an experiment: build them in?**
    [experiments/regex](native/experiments/regex/README.md) ports `no-misleading-character-class`
    (the residual rule with the most real findings), `no-useless-escape`,
    `no-useless-backreference` and `no-invalid-regexp` over TypeScript's parser, with ESLint's own
    regexpp (4.12.2) and the scope owner's `ReferenceTracker` port (now shared as
    `trackGlobalCalls`, which `no-obj-calls` uses too). All four agree with ESLint on every corpus
    with nothing missed or extra, and at line, column and message: 49,803 findings over 11,758
    files, among them 1,829 real ones (1,478 in seven installed copies of emoji-regex). The
    `no-useless-escape` port reports each escape, which settles decision 8 if this route is taken.
    A yes needs a dependency on regexpp and a home: the scope owner (wider than scope, decision
    4's question) or a third owner. `RegExp(…)` patterns go through a port of the part of
    `getStaticValue` the corpora need (literals, templates, `String.raw`, binary operators, regex
    getters, `join`, effectively constant names): it follows 40 of the 40 real calls whose pattern
    `getStaticValue` resolves, counted with eslint-utils itself. Not built into an owner, not a
    candidate.
13. **Six syntax and text rules, built as scope candidates, off by default: own them?**
    `neostandard/scope/syntax.js` ports `no-dupe-keys`, `no-dupe-class-members`,
    `no-loss-of-precision`, `no-unexpected-multiline`, `no-irregular-whitespace` and `unicode-bom`
    over TypeScript's parser and scanner, with no scope model and no dependency (measured first in
    [experiments/syntax](native/experiments/syntax/README.md)). All six agree with ESLint on every
    corpus at line, column and message, though they rarely fire on real code (2 real findings).
    They are candidates of the scope owner ([ADR 0026](docs/adr/0026-owner-candidates-off-by-default.md)),
    which widens what that owner is: decision 4's question. A third owner was considered and not
    made (it would parse every file a second time). A yes turns them on; the three approximate
    ast-grep candidates (`no-dupe-keys`, `no-unexpected-multiline`, `no-irregular-whitespace`)
    would then go. With decision 12, ten of the 25 residual rules have an exact port over the
    parser the scope owner already uses.

What each answer to decisions 4 and 5 would ship in neostandard-native (129 of 154 rules leave
ESLint today):

| Answer | Rules that leave ESLint | Change |
| --- | --- | --- |
| 4 yes: the scope owner stays | 129 | none |
| 4 yes, with its candidates | 142 | + `no-unused-vars`, `no-unreachable`, `no-fallthrough`, `array-callback-return`, `no-unmodified-loop-condition`, `no-import-assign`, `no-obj-calls`, and the six syntax and text rules of decision 13 (built, exact, off by default) |
| 4 no: it goes back to being a spike | 123, or 124 | − its 6; + `no-const-assign` if a filtered tsc check takes it (exact) |
| 5 yes, with its candidate | 130 | + `no-dupe-args` (built, exact, off by default) |
| 4 no, 5 yes, close counts | 125, or 126 | as 4 no, + `no-dupe-args`, + `no-unused-vars` through tsc instead: close, not built (36 of ESLint's 252 test findings missed; a finding under `@ts-nocheck` not reported, by decision 7; [filtered tsc](native/experiments/tsc/README.md#no-unused-vars-through-filtered-tsc)) |
| 5 no: tsc owns only `no-undef`, by its own decision | 128 | − `no-this-before-super` |

The answers are independent: yes to both, with every candidate, gives 143; a yes to decision 8
adds `no-useless-escape` to any of these. Turning a candidate on ([ADR 0026](docs/adr/0026-owner-candidates-off-by-default.md)): remove it
from `CANDIDATES` in `neostandard/scope.js` or `neostandard/tsc.js` (for tsc, also add its
`DECIDED` entry in `tools/ledger.js`, the authority), re-measure that owner's evidence, run
`npm run generate`, and turn the distribution check's "off by default" row around. Tried with
all fourteen candidates on and reverted (2026-12-22, after the syntax rules were built): 143 left
ESLint (tsc 3, scope 19, ESLint 11), both layers kept all fourteen in ESLint, and every check
passed but the seven "off by default" rows (43 of 50). The comment-globals evidence must be
re-measured too, as it reads both owners.

The 25 residual rules by ESLint's findings with neostandard's options (one referee run,
2026-12-22): the real corpus (5,110 files, unformatted, so the style rules lead) and the fixtures.

<details>
<summary>Residual rules by findings</summary>

| Rule | Real | Fixtures |
| --- | ---: | ---: |
| `@stylistic/indent` | 285,159 | 7 |
| `@stylistic/no-tabs` | 188,893 | 1 |
| `no-misleading-character-class` | 1,605 | 0 |
| `no-useless-escape` | 224 | 47 |
| `no-unused-vars` | 121 | 246 |
| `@stylistic/generator-star-spacing` | 89 | 5 |
| `@stylistic/yield-star-spacing` | 72 | 1 |
| `no-fallthrough` | 39 | 24 |
| `no-unmodified-loop-condition` | 35 | 17 |
| `n/no-deprecated-api` | 9 | 0 |
| `array-callback-return` | 7 | 0 |
| `constructor-super` | 2 | 2 |
| `no-unexpected-multiline` | 2 | 11 |
| `no-dupe-args` | 1 | 1 |
| `n/process-exit-as-throw` | 0 | 0 |
| `no-dupe-class-members` | 0 | 1 |
| `no-dupe-keys` | 0 | 35 |
| `no-import-assign` | 0 | 2 |
| `no-invalid-regexp` | 0 | 0 |
| `no-irregular-whitespace` | 0 | 34 |
| `no-loss-of-precision` | 0 | 0 |
| `no-obj-calls` | 0 | 4 |
| `no-unreachable` | 0 | 26 |
| `no-useless-backreference` | 0 | 0 |
| `unicode-bom` | 0 | 1 |

</details>

What the 17 then without a candidate need (read from each rule's source, 2026-12-22; the six syntax
rules have since become scope candidates, so 11 are left without one): a regular-expression
parser (all four exact in an experiment, decision 12: `no-misleading-character-class`,
`no-useless-escape`, `no-invalid-regexp`, `no-useless-backreference`), syntax or text only, no scope
model (all six built as scope candidates, off by default, decision 13: `no-dupe-keys`, `no-dupe-class-members`,
`no-loss-of-precision`, `no-unexpected-multiline`, `no-irregular-whitespace`, `unicode-bom`), the
project as well as the file (`n/no-deprecated-api`: which APIs it reports, and how, follows the
nearest `package.json`'s `engines.node` unless configured, which owners that read one file at a time
do not see; it also tracks modules through `require`, `import` and `process.getBuiltinModule`,
which the scope owner's tracker port, globals only, does not), and the blocked ones (the four
style rules, `constructor-super` for U20, `n/process-exit-as-throw` for decision 6).

## Milestones

| Milestone | State | Gate (handover §16) | Result |
|---|---|---|---|
| **C0** core resolver | ✅ | Deterministic resolution; missing/cycles/boundaries/security fail closed; no engine semantics | Met for the C0 subset. 58 fixtures pass in 3 independent implementations. |
| **C1** ESLint ponyfill | ✅ / partial | Real flat-config equivalence; no unwanted writes; native CLI and editor/LSP smoke | Equivalence, no-write and LSP gates met on Linux. The real-editor GUI is untested (see below). |
| C2 sets, defaults, layers | ⬜ | | Rejected explicitly today (`UNSUPPORTED_FEATURE`) |
| C3–C7 | ⬜ | | See [ROADMAP.md](ROADMAP.md) |

## Capabilities

### Core (format, resolution, discovery)

| Capability | State | Evidence |
|---|---|---|
| Manifest parsing: `version`, `root`, `extends` (3 forms), `sources`; unknown fields rejected | ✅ | `syntax/*` fixtures |
| Deferred vocabulary (`layers`, `defaults`, `sets`, `include`/`add`/`remove`) rejected as `UNSUPPORTED_FEATURE` | ✅ | `syntax/deferred-features` |
| Portable reference rules, filename keys, invalid UTF-8, BOM | ✅ | `syntax/*`, `paths/*` |
| Ordered expansion, REPLACE folding, provenance, replaced operations kept | ✅ | `resolution/*` |
| Cycle detection by canonical identity (including symlink aliases and loops) | ✅ | `security/cycle-*`, `security/symlink-loop` |
| Access policy on canonical paths, trusted bindings | ✅ | `security/outside-read-root`, `symlink-escape`, `trusted-binding-outside-root` |
| Resource limits (depth 64, 10,000 operations, 1 MiB per manifest, 16 MiB total) | ✅ | `security/*-limit` |
| No artifact execution | ✅ | `security/no-code-execution` (sentinel) + boundaries test (no `vm`, `child_process`, `worker_threads` or network imports; no writes in core) |
| Discovery: nearest wins, no merge, `root` semantics, conflicts, alias families, managed stubs, fail closed | ✅ | `discovery/*` |
| Discovery interface specified (SPEC draft 0.3 §5): request, result and trace; candidate order and defaults; any entry counts as present; empty read roots. An empty `candidates` list now means `[filename]` in JS too, as in Go and Rust | ✅ | `discovery/{filename-not-a-candidate,empty-candidates,native-candidate-order,any-entry-is-physical,dangling-symlink-is-physical}`, `security/empty-read-roots` |
| Deterministic, implementation-independent ordering | ✅ | `resolution/source-key-order` in JS, Go and Rust |

### Ponyfill (JS, `configsrc` CLI)

| Capability | State | Evidence (`test/filesystem/ponyfill.test.js` unless noted) |
|---|---|---|
| `resolve`, `explain`, `plan`, `sync`, `check`, `clean` | ✅ | whole suite; `npm run demo` |
| `check --json` contract `configsrc-check/1`: closed JSON Schema, status agrees with exit code, ordered findings with `action` ([ADR 0017](docs/adr/0017-check-json-contract.md)) | ✅ | `test/filesystem/check-json.test.js` (19 tests: every finding code, the error envelope, empty stdout on usage errors, schema mutations) |
| Command line on peowly + peowly-commands: per-command flags, `--help`, `--version`, every error exits 2 ([ADR 0015](docs/adr/0015-cli-on-peowly.md)) | ✅ | `test/filesystem/cli.test.js` (8 tests) |
| Idempotent sync: bytes, inode and mtime unchanged on re-run | ✅ | *creates the stub and state, then a second sync changes nothing* |
| Generated stub is a working native config, not a copy | ✅ | *imported by Node*; integration *generates a reference stub* |
| Specifier escaping (spaces, `#`, `%`, quotes, Unicode) | ✅ | *escapes import specifiers*; unit specifier cases |
| Ownership: unmanaged and handwritten files are never overwritten; `--adopt` only for identical bytes | ✅ | *sync: ownership and conflicts never destroy bytes* (9 tests) |
| Dirty-output detection, input-change detection (`STALE_PLAN`) | ✅ | *refuses a manually edited owned output*, *detects changed inputs* |
| Symlinked destinations are never written through | ✅ | *never writes through a symlinked destination* |
| Hostile or invalid state cannot authorize writes or deletes outside allowlisted outputs | ✅ | *state safety* (3 tests) |
| Retirement only with `--prune`; `clean` keeps edited files | ✅ | *retirement and clean* |
| Read-only commands write nothing | ✅ | Run under `node --permission` without write grants, plus a control test showing `sync` is refused there |
| Lock never stolen; parallel syncs converge | ✅ | *locking and crash recovery* |
| Crash recovery at 4 injection points + interrupted delete + third-party change | ✅ | 6 crash tests (subprocess `process.exit` at hook points) |
| Adapters other than ESLint: dprint, tsconfig, ast-grep ([ADR 0011](docs/adr/0011-adapters-for-non-eslint-engines.md)) | ✅ | `test/unit/adapters.test.js`; a mapped filename without an adapter is a warning, never written |
| ESLint TypeScript configs (`eslint.config.ts`), layers | ⛔ | `UNSUPPORTED_COMPOSITION`, exit 2 (ADR 0005) |

### Real-engine parity (`test/integration/eslint-parity.test.js`)

Real ESLint, real unmodified `@voxpelli/eslint-config` `index.js` (through a symlinked
`policy-deps/` binding with `--allow-read`), compared against a baseline project with a handwritten
`eslint.config.js` that imports the same file.

| Check | State |
|---|---|
| Binding outside the project is refused without `--allow-read` | ✅ |
| Node API, cwd = project root: same config file choice, ignore results, effective config per file (`calculateConfigForFile`), findings and fix output | ✅ |
| Node API, cwd = nested directory: same | ✅ |
| CLI binary: same exit code and diagnostics | ✅ |
| Linting does not modify the materialized project; `check` stays clean | ✅ |
| `eslint --fix` rewriting the stub is detected (`DIRTY_OUTPUT`) and never overwritten | ✅ |

### Editor / language server (`test/lsp/eslint-lsp.test.js`)

Headless LSP client against the real `vscode-eslint` server (from vscode-langservers-extracted),
pull diagnostics (`textDocument/diagnostic`).

| Check | State |
|---|---|
| Same diagnostics for the same saved bytes: materialized project vs baseline vs CLI | ✅ |
| Unsaved buffer content linted with the materialized policy | ✅ |
| Real VS Code (or another editor) GUI, extension activation, workspace trust prompt | ⬜ untested |
| Reload when `.config-src` changes (requires `sync`, then server config reload) | ⬜ untested |

### SDKs

| SDK | State | Evidence |
|---|---|---|
| JavaScript core + ponyfill | 🧪 | All suites above |
| Go read-only core | 🧪 | `go vet`; `go test` runs 58/58 fixtures + `ExampleResolveConfigSource` |
| Rust read-only core | 🧪 | `cargo test` runs 58/58 fixtures + doctest; `clippy -D warnings` and `fmt --check` clean |
| Mutation check | ✅ | Corrupting `cycle-indirect`'s expected code failed all three runners (then reverted) |

## Post-ESLint experiment: neostandard-native and voxpelli-native (🧪)

Measured on ESLint 10.16.0 and neostandard 0.14.1 over fixtures and 5,110 real files
(policy in [ADR 0010](docs/adr/0010-evidence-based-rule-ownership.md), per-rule table in
[native/LEDGER.md](native/LEDGER.md)).

| Engine | neostandard-native owns | Evidence | Not owned, and why |
|---|---|---|---|
| ast-grep 0.51.4 | 89 of 154 rules (12 of them check dprint's output) | `native/evidence/differential.json`: every finding agrees in every corpus, including the edge-case fixtures below | 6 ports are approximate (`native/neostandard/candidates/`). Five stay with ESLint (`no-dupe-keys`, `no-fallthrough`, `no-irregular-whitespace`, `no-unexpected-multiline`, `no-useless-escape`); `curly` went to dprint instead (ADR 0019) |
| dprint 0.67.1 | 32: 31 of 47 @stylistic rules, and `curly` ([ADR 0019](docs/adr/0019-dprint-owns-core-layout-rules.md)) | `native/evidence/dprint-compliance.json`: 0 findings after formatting, idempotent | indent, no-tabs and generator/yield star spacing (a true conflict: dprint has no option) remain with ESLint |
| TypeScript checker | 2, through `native/neostandard/tsc.js` (was `no-undef.js`), one program filtered per rule: `no-undef` by maintainer decision ([ADR 0022](docs/adr/0022-tsc-owns-no-undef.md)), `no-this-before-super` on "tsc first" ([ADR 0025](docs/adr/0025-tsc-owner-this-before-super.md); confirmation open) | `native/evidence/tsc-owner.json`, both rules on every rule's corpora: `no-undef` 389 of 389 fixture and 587 of 587 real findings, 121 on ESLint's tests, 1,206 and 4,903 on their variants; `no-this-before-super` 1 fixture, 12 own-fixture, 23 on ESLint's tests, 3,608 and 14,302 on their variants; no extras, no misses. Plain tsc: `native/evidence/tsc-coverage.json`, 3 rules exact, 4 covered, 8 partial | Plain tsc owns nothing: neostandard does not type-check. The checker needs `typescript`, and ignores globals a project adds |
| Scope model (ours) | 6: `prefer-const`, `no-redeclare`, `no-use-before-define`, `no-const-assign`, `no-class-assign`, `no-func-assign`, through `native/neostandard/scope.js` ([ADR 0024](docs/adr/0024-scope-owner.md); maintainer confirmation open) | `native/evidence/scope.json`: exact on the fixtures, its own fixtures, 5,110 real files, ESLint's own tests for the six rules and their parenthesis and comment variants (2,437 real `prefer-const` and 46 `no-func-assign` findings) | No autofix (ESLint fixes `prefer-const`), no suppression comment (`--rules` leaves a rule out); needs `typescript`. In the layers, `no-const-assign` and `no-class-assign` stay with tsc (ADR 0018) and the other four stay in ESLint |
| Residual ESLint | 25 rules | `native/neostandard/eslint.config.js`, generated | — |

**voxpelli-native** ([native/voxpelli/LEDGER.md](native/voxpelli/LEDGER.md),
[ADR 0012](docs/adr/0012-layered-native-distributions.md),
[ADR 0014](docs/adr/0014-generic-layer-generator.md), [ADR 0018](docs/adr/0018-layer-over-a-layer.md))
builds on neostandard-native, now through the no-style layer below, and moves 120 of
`@voxpelli/eslint-config`'s 615 rules to other engines, in `.js`, `.cjs` and `.mjs` files only:
- **ast-grep, 85, all inherited:** 74 ports configured identically and measured on source, 10
  ports that check formatted code (from neostandard-native), and `object-shorthand` (from the
  no-style layer).
- **dprint, 32:** its own dprint settings, which extend neostandard-native's (`curly` included, ADR 0019).
- **tsc, 3:** `no-const-assign`, `no-class-assign` and `no-this-before-super`, through the
  `tsconfig.json` it inherits from the no-style layer.

**Correction (2026-12-22).** tsc had 7. `tools/tsc-coverage.js` measured its candidates on the
fixtures and the real corpus only. Measured since on ESLint's own tests for each rule and their
parenthesis and comment variants, as the shipped owners are, tsc misses findings for
`no-obj-calls` (20 of 76 on ESLint's tests), `no-import-assign` (25 of 59),
`no-dupe-class-members` (4 of 40) and `no-dupe-args` (12 of 236 comment variants). They are back
in ESLint in both layers (ADR 0020: an unrecorded miss does not leave ESLint).

**Correction (ADR 0014).** The previous push claimed 122. It turned the moved rules off in
`.ts` files too, which ast-grep never reads; it moved `no-unused-expressions`, which voxpelli sets
differently in tests; and it gave `no-dupe-keys` and `no-unreachable` to tsc on evidence measured
before 8 of today's 15 fixtures existed. Re-measured, tsc misses findings for both. The layer is
now built by `native/tools/layer.js --layer voxpelli`, which checks all three and refuses
evidence whose inputs have changed since it was measured.

**Measured file kinds only (ADR 0016).** The evidence covers `.js`, `.cjs` and `.mjs`. Every
ast-grep port now sets `files` to those kinds, dprint excludes the rest through
`typescript.associations`, and both generators (`ledger.js` for the root, `layer.js` for layers)
refuse a port or a dprint config that reads more. So `.jsx`, `.ts` and every other kind are
exactly the upstream ESLint config, with no ast-grep findings and no formatting. Before this,
neostandard-native handed `.jsx` to ast-grep and dprint unmeasured. Every evidence file also
records the digests of both lockfiles, so an ESLint plugin update, or a lockfile change to the
packages the real corpus is read from, makes it stale. A `node_modules` that drifts from an
unchanged lockfile still goes unseen. Re-measured that way, no ownership changed.

**voxpelli-nostyle-native** ([native/voxpelli-nostyle/LEDGER.md](native/voxpelli-nostyle/LEDGER.md),
ADR 0016), from the same generator: `@voxpelli/eslint-config` with `{ noStyle: true }`, 78 of its
563 rules moved (75 to ast-grep, 3 to tsc, after the correction above), no dprint. It had 78 (71 ast-grep) before the four promotions below. It does not extend neostandard-native's
manifest, which would inherit `dprint.json`: a manifest cannot drop an inherited output before
C2's `remove`. It lists its own three outputs instead, and its `sgconfig.yml` runs the base's
ports by path. Splitting the base into a core and a full manifest would also work today.

**A layer over a layer** ([ADR 0018](docs/adr/0018-layer-over-a-layer.md)). In every sampled
`.js`, `.cjs` and `.mjs` path, `voxpelli()` enables every rule `voxpelli({ noStyle: true })` does,
set the same way, plus 52 style rules, so
voxpelli-native is now a layer over voxpelli-nostyle-native:
- the `object-shorthand` ports live in the no-style layer (exact under its options: 9/9 and
  1,051/1,051), which moves that rule out of ESLint there; voxpelli-native inherits them;
- each rule is governed by the nearest ancestor that enables it, so voxpelli still inherits the
  ten style ports from neostandard-native, which the no-style layer does not enable;
- voxpelli's manifest extends the no-style layer's and inherits its `tsconfig.json`; its
  `dprint.json` still extends neostandard-native's, and its ESLint config still calls
  `voxpelli()`. It has two parents, and no `layers` key was needed.

voxpelli-native's owners and its generated `eslint.config.js` were unchanged by the restacking.

Ports that check dprint output are inherited only on a measurement of this layer's own dprint
output, under voxpelli's options (`differential.js --layer voxpelli --inherited`,
[evidence](native/evidence/voxpelli/inherited-formatted.json)). Ten of the twelve are exact there.
`@stylistic/semi-spacing` and `@stylistic/quote-props` are not exact, so ESLint keeps them.

A layer port that rebinds a base port must restate the base port's `files` and `ignores`. ast-grep
ignores both on a utility, so the generator throws when they differ.

**Altering an inherited rule** ([ADR 0013](docs/adr/0013-altering-inherited-ast-grep-rules.md)):
voxpelli sets `object-shorthand` with `avoidQuotes`. A layer port (in the no-style layer since ADR 0018) **rebinds** neostandard-native's
port:
- the base port's directory is loaded through `utilDirs`, where ast-grep reads a rule file as a
  utility;
- the layer's rule keeps the id and composes the base rule, minus string keys;
- a second layer port covers the method check that `avoidQuotes` adds.

Nothing is copied. Measured against ESLint configured with the upstream's own options
(`differential.js --layer voxpelli-nostyle`, `native/evidence/voxpelli-nostyle/differential.json`,
since ADR 0018 moved the ports to the no-style layer), the two ports agree exactly: 9/9 fixture findings and 1,051/1,051 real-corpus findings. The ast-grep
behaviour this relies on (rule files read as utilities, captures not visible across a utility,
unknown `sgconfig.yml` keys ignored silently, overrides only on the command line) was measured
with the CLI and the language server. The upstream additions that would simplify layering are
logged as U4–U7 in [UPSTREAM.md](UPSTREAM.md).

**Edge-case fixtures, and "exact" made stronger.** Sixteen edge-case files, most from the ast-grep research
(`native/fixtures/edge-*.js`), with the lines its ports still missed. Added to the
fixtures, they showed that five shipped ports counted as exact were not:
`no-cond-assign` missed `||=`, `+=` and the other compound assignments in a test;
`no-shadow-restricted-names` missed a parameter named `undefined` (tree-sitter gives it its own
node kind); `accessor-pairs` did not pair `'x'` with `x`; `no-global-assign` treated
`for (const X of ...)` as a write to the global; and `no-extra-boolean-cast` reported a locally
shadowed `Boolean`. All five are fixed and exact again on fixtures and the real corpus. So
"exact" was weaker than this table implied, and it still means exact on the measured corpus only:
other ports list gaps in their notes that no fixture exercised.

A first audit of those notes (fixtures `edge-shadowed-names.js`, `.cjs` and
`edge-shadowed-eval.cjs`) covered the eight ports whose notes said they ignore a shadowed
global. Six really did differ from ESLint: `no-array-constructor`, `no-new-native-nonconstructor`,
`prefer-regex-literals`, `no-async-promise-executor`, `no-extend-native` and `no-undef-init`. They
now use the shadow guard and are exact again on fixtures and the real corpus. Two notes were
wrong: ESLint reports a direct `eval(...)` call even when `eval` is a local binding, and
`no-useless-call` already agreed. A second fixture pair (`edge-scope-notes.js`, `.cjs`) measured
the scope gaps noted by four more ports. Three differed and are fixed: `camelcase` reported a
name again where a `var` redeclares a parameter, a function or a `var` in an enclosing block;
`n/no-path-concat` ignored a local `__dirname`; `no-ex-assign` treated a default value or a
computed key in a destructuring target as a write. `n/handle-callback-err` already agreed. The
`camelcase` fix first over-matched one real file (a `let` in a block that shadows a parameter),
and the first `no-ex-assign` fix took 17 s on a stress file; the differential and `npm run
stress` caught both before commit. A review round then added cases the fixes themselves had
not measured, and four more disagreements were fixed: a single arrow parameter and a parameter
default in `camelcase`, a function declared after a `var` of the same name, and a shadowed
`window` in `window.eval(...)` (ESLint resolves that one, though not a direct `eval` call).
`camelcase`'s search for an earlier declaration is quadratic in the number of `var`s in one
scope: 19 s and 38 s on the two 5,000-declaration stress files (17 s and 11 s before), now
recorded exceptions in `tools/stress.js`, like `no-duplicate-case`. Still unmeasured: the guard's own gap (`/* global */`
comments) and the remaining syntactic approximations named in the ports' notes.

With the same fixtures, four candidates became exact and moved to `rules/`: `no-sparse-arrays`
(one report per hole, from the comma tokens), `no-new-func` and `no-new-wrappers` (with the
shadow guard) and `no-constant-condition` (ESLint's `isConstant` as two mutually recursive
utilities). The shadow guard is written once, in `no-global-assign`, and copied into each port
that needs it by `native/tools/shadow-guard.js`, checked by `npm run check:generated`: an
ast-grep utility in `utilDirs` cannot see the calling rule's metavariables, and parameterized
utilities, which can take the name as an argument, are experimental (UPSTREAM.md U12). The
`curly`, `no-dupe-keys` and `no-unexpected-multiline` candidates improved but stay approximate,
with their remaining misses in the fixtures.

**Port performance.** A stress run (`npm run stress` in `native/`, `native/tools/stress.js`)
scans each port alone over files of 5,000 to 10,000 siblings. Six shipped ports took 13 to 27 s on
one such file, because `inside` with `field` and `nthChild` cost time per sibling and constraints
are checked only after a rule has matched (read in ast-grep's source, UPSTREAM.md U10). With the
cheap `kind` and name checks first, all 94 ports are under 2 s on every stress file, most under
0.1 s. The one exception, recorded in the tool, is `no-duplicate-case` at about 7 s on a
5,000-case `switch`. The stress run is not part of `npm test`: it takes about 90 s.

`native/tools/distribution-check.js` syncs four projects with the real CLI (neostandard-native,
voxpelli-native, a project three manifests deep, and voxpelli-nostyle-native) and checks ESLint,
ast-grep, dprint and tsc findings, including the rebound rule in both layers, the inherited
formatted `quotes` port, the inherited `tsconfig.json` and the hand-off (ESLint still reports a
moved rule in `.ts`; ast-grep leaves a rule set differently in tests alone; no style at all in the
no-style project, and `curly` braced by dprint): 50 of 50 pass. `npm run check` in
`native/` runs it and `--check`s every generated file; it needs `native/node_modules` and is not
run in CI. The dprint, ast-grep and tsconfig ponyfill adapters
([ADR 0011](docs/adr/0011-adapters-for-non-eslint-engines.md)) are tested against the real
engines in `test/unit/adapters.test.js`.

## Proposals (not applied)

| Item | Where |
|---|---|
| Add `.config-src` (and a `files` entry) to `@voxpelli/eslint-config` | 📝 [docs/proposals/eslint-config/](docs/proposals/eslint-config/README.md) |
| Report the `@stylistic/array-bracket-spacing` autofix bug (still present in 6.1.0); the unicorn bug is fixed in the latest release | 📝 [UPSTREAM.md](UPSTREAM.md), **not reported**, needs approval |
| Decide generator and yield star spacing: keep neostandard's `function *` and accept that dprint's output fails it, or let dprint win | 📝 [UPSTREAM.md U8](UPSTREAM.md#u8-dprint-has-no-option-for-generator-and-yield-star-spacing), maintainer's decision |
| A `standard`-style runner for the native distributions: one command that runs dprint, ast-grep (with `--json=stream`), tsc and the residual ESLint and prints one report. It would also choose ast-grep's output, whose default report is slow on many findings in one long line (UPSTREAM.md U11). Decided (ADR 0021): a command per distribution on a shared library, not ConfigSrc's core, which has no task runner (RFC-C §01). Prior art, read in its README only: polylint's `poly`, one `poly.toml` driving ruff, oxlint, biome and others as downloaded components | 📝 decided, not built |
| Share the shadow guard through a parameterized ast-grep utility instead of generated copies. Works on 0.51.4 (checked), but experimental upstream and turns off kind-based pruning | 📝 [UPSTREAM.md U12](UPSTREAM.md#u12-ast-grep-global-utilities-cannot-see-the-callers-metavariables) |
| Audit the ports whose notes list gaps no fixture exercises, by adding those cases as fixtures | 🔶 twelve ports' scope notes measured, ten ports fixed (see above, `no-eval`'s member form included). Left: `/* global */` comments, which the guard ignores, and other approximations the notes name. Each gap found needs a fix or moves a rule back to ESLint |
| [polint](https://github.com/oaiz-io/polint) 0.6.2 as a scope engine, **measured** ([experiment](native/experiments/polint/README.md)): six scope rules rebuilt on its Oxc symbol and reference facts; `no-const-assign`, `no-class-assign`, `no-func-assign` and `no-global-assign` agree exactly with ESLint on fixtures and the real corpus, `no-import-assign` misses a namespace-member write and `no-redeclare` reports an Annex B catch redeclaration. The CLI ships prebuilt for Linux and macOS (we built it from source, the heavier route), but each consumer would still compile the Rust rule pack with cargo (and keep a cache, 1.6 GB for this corpus), and the facts have no syntax tree, so it fits repository policy, not the preset. Not wired in | 🧪 experiment; no ledger change (ADR 0010) |
| What a complete move past ESLint needs, and the gaps that block it: a semantic engine for the residual (tsc first, then a spike of our own; oxlint and Biome ruled out as all-in-one linters, ADR 0021), suppression comments as a consumer migration, not a gap (measured: `ast-grep-ignore` suppresses a moved rule, and the residual ESLint reports the old `eslint-disable` as unused), autofix (25 moved rules that ESLint can fix have no fix in their port), one runner, editor, file kinds, consumer overrides, parse errors, and ESLint kept as the maintainers' oracle | 📝 [proposal](docs/proposals/post-eslint/README.md) |
| Direction decided for the native distributions ([ADR 0021](docs/adr/0021-post-eslint-direction.md)): documented approximation may replace exact agreement, but the ledger's `approximate` status is not built, so exactness is still enforced; voxpelli full parity is a goal; the first release covers JavaScript and TypeScript, and no TypeScript is measured yet; the work splits into separate repositories later | 📝 decided, not built |
| tsc on neostandard's 16 scope and control-flow rules, **measured** ([experiment](native/experiments/tsc/README.md)): exact on `no-const-assign`, `no-obj-calls` and `no-this-before-super`, all firing only on fixtures (later corpora changed two of these: `no-obj-calls` misses ESLint's tests, and plain tsc over-reports `no-this-before-super` in a class that extends `undefined`); `no-unused-vars` close when matched by name (118 of 121 real findings, every pairing unambiguous; 240 to 246 of 246 on the fixtures, where 6 pairings share a name; the 3 misses are `_`-prefixed destructured names; extras in named classes, mostly unused JSDoc imports); the `no-class-assign` and `no-import-assign` mappings are too broad; `no-undef` close in code after a mapping fix (945 of 965; the extras are names in JSDoc types, which ESLint does not read); partial on `no-redeclare`, `no-use-before-define`, `no-unreachable`, `no-func-assign`, `constructor-super` and `no-fallthrough`; nothing for `array-callback-return`; no diagnostic for `prefer-const` (2,480 findings) or `no-unmodified-loop-condition`. Harness timing, not like-for-like: 32.9 s for tsc against 12.1 s for ESLint on 5,110 files, with 95% of tsc's diagnostics unrelated. **Challenged** (`challenge.mjs`): the first `no-undef` result came from three missing diagnostic codes, not from `lib.dom`; the other differences are labelled by script (`falls through` comments, empty clauses, `catch` after a `try` that cannot throw, TS2300 on `require` aliases); on `var`-free code three of the rules have almost nothing to find. The tsc evidence and ledger were regenerated for the fixed mapping. The challenge then led to `no-undef` moving to a filtered checker (next row) | 🧪 experiment |
| `no-undef` owned by a filtered TypeScript checker in neostandard-native, **verified** ([ADR 0022](docs/adr/0022-tsc-owns-no-undef.md)): `native/neostandard/no-undef.js` (now `tsc.js`, ADR 0025) reports name diagnostics at identifiers against ESLint's own globals (generated `globals.d.ts`, no TypeScript lib or `@types`), file by file, 19 name diagnostics (namespaces excluded), not in JSDoc, not on `typeof` operands (parenthesized too), plus expando-only names such as `self`. Exact: 389 of 389 fixture and 587 of 587 real findings, and on ESLint's own tests for the rule and their parenthesis and comment variants (43, 200 and 788 findings, 2026-12-22), no extras (`native/evidence/no-undef.json`, now `evidence/tsc-owner.json`). The ledger moves the rule only for a listed maintainer decision and fresh exact evidence; the distribution check runs the checker in a project. Every difference found on the way has an intent verdict in the tsc experiment's README; the maintainer accepted three improvements (async IIFE dead-zone read, empty `case` after a blank line, unused private members and JSDoc imports) for any later owner of those rules | ✅ verified; needs `typescript`; project globals and `eslint-disable` comments do not reach it |
| ast-grep rule tests for every shipped port, **verified** against ESLint: 94 test files, 1,401 cases (`<distribution>/rule-tests/`), each checked by `native/tools/rule-tests.js` (same lines and counts as ESLint, or clean in both; columns are not compared) and run by `ast-grep test`, so they keep working without ESLint. Writing them found **24 snippets where a port and ESLint differ**, none of them in the fixtures or the real corpus: parentheses (`delete (x)`, `((new Foo()))`, `(x) === x`, `x === (NaN)`), `self` taken as a global object, missing shadow guards (`no-implied-eval`, `no-object-constructor`), destructuring (`[a] = [a]`, `{ x: x = 1 }`, `{ NaN }`) and single cases. 23 are fixed and 1 is an accepted improvement. Agents' parenthesis checks then found 47 more snippets. A systematic sweep (`rule-tests.js --parens`, which wraps every expression of every case in one or two pairs of parentheses) showed the class was far wider: 920 of 7,999 variants disagreed, across 50 ports, nearly all misses on parenthesized callees, assignment targets and operands such as `(a) = a` or `new (Promise)(...)`. All 50 were fixed the same day with recursive utils (five by hand, the rest by five agents, each verified with the sweep, the differential and the stress budget): **the sweep now agrees on all 8,979 variants** (2026-12-22), and it runs in `npm run check` with a ratchet (`paren-gaps.yml`, now empty). What the rule tests still find is recorded (52 entries: 12 open misses, each a gap its port's note states; 39 engine defects, U16 and U18; 1 accepted) in `neostandard/rule-divergences.yml`, checked to still differ, and listed in the ledger, which now says "exact" means no difference on the measured corpora: 30 of the 89 shipped ports have no real-corpus finding. 30 cases parse only as CommonJS scripts, where neostandard gives a parse error. Runs in `npm run check` in `native/`, locally only (CI does not run `native/`). ESLint's own tests then contradicted "no over-reports": `native/tools/upstream-tests.js` extracts the 4,667 code snippets of ESLint v10.16.0's tests for the 71 core rules neostandard ports (parsed, never run) and lints each with ESLint and the ports. The ports **over-report on 46 snippets, in 15 rules**, and miss on 185; a snippet counts as an over-report when the ports report more than ESLint on any of its lines, so one snippet can be both (ratchet: `neostandard/upstream-gaps.yml`; listed per port in the ledger). Many over-reports are shadowed names (`function f(Object)`, `function foo(undefined)`). Under ADR 0020 the ports of those 15 rules are fixed or sent back to ESLint; neither has happened yet. The run needs the network once per ESLint version and is not in `npm run check`. Plugin rules (`n/`, `promise/`, `@stylistic/`) have no such corpus here yet. Two adversarial reviews | ✅ tests verified; ⛔ upstream over-reports on 46 snippets in 15 rules, against ADR 0020; 🧪 13 recorded misses, 185 upstream snippets missed, 22 engine defects (U16), 1 accepted |
| Our own scope analysis, **measured, now shipped** ([experiment](native/experiments/scope/README.md)): a model of about 440 lines over TypeScript's parser (no type checker, nothing installed) and three rules translated from ESLint's source. Exact against ESLint on the fixtures, on spike fixtures and on 5,110 real files: `prefer-const` 2,437 of 2,437, `no-redeclare` 133 of 133, `no-use-before-define` 40 of 40. Also exact, after two fixes, on ESLint's own tests for the three rules (459 snippets) and on their and the spike fixtures' parenthesis and comment variants (3,122 and 14,033), 2026-12-22. It now runs six rules: see the Scope model row above. Deliberate breaks show up as 60 and 600 extras. Graduated 2026-12-22: `native/neostandard/scope.js` owns the three rules (ADR 0024, row above); control flow, `no-undef` and `no-unused-vars` are not attempted | ✅ owner in neostandard-native (maintainer confirmation open) |
| The four regular-expression rules over TypeScript's parser and ESLint's own regexpp, **measured** ([experiment](native/experiments/regex/README.md)): `no-misleading-character-class`, `no-useless-escape`, `no-useless-backreference` and `no-invalid-regexp`, with `RegExp(…)` calls followed through the scope owner's tracker. Exact on every corpus at line, column and message (49,803 findings over 11,758 files, 1,829 of them real); the pattern evaluator follows all 40 real calls whose pattern eslint-utils resolves. Nothing added to an owner; no dependency added (decision 12) | 🧪 experiment |
| Six syntax and text rules over TypeScript's parser and scanner, **built, off by default** (`neostandard/scope/syntax.js`, scope candidates; [ADR 0026](docs/adr/0026-owner-candidates-off-by-default.md)): `no-dupe-keys`, `no-dupe-class-members`, `no-loss-of-precision`, `no-unexpected-multiline`, `no-irregular-whitespace`, `unicode-bom`. Exact on every corpus through the shipped path and at line, column and message (2 real findings). ESLint keeps them until decision 13 | ✅ built · ⏳ decision |
| Engine leads for the residual rules, from the engines research (scratch measurements, **not** in our harness unless marked): `@stylistic/no-tabs` exact by a per-line text check (635/635 after formatting; needs a new engine); `unicode-bom` by dprint (verified behaviour, but no BOM in the corpus); tsc refinements (filter TS2300 by node kind, attribute TS7029 to the next case) that could turn "covers" rows exact for voxpelli but move no ownership | 📝 this table; `curly` → dprint was measured in the harness and applied ([ADR 0019](docs/adr/0019-dprint-owns-core-layout-rules.md)) |

## Findings from real-engine testing

1. **Loading the dependency config directly is not equivalent.** neostandard's
   `resolveIgnoresFromGitignore` locates `.gitignore` relative to `process.cwd()`. A generated root
   stub preserves native behaviour; any "load the package config directly" shortcut does not.
   (integration test *finding: loading the dependency path directly…*)
2. **An in-project binding directory is linted.** ESLint ignores `node_modules/` by default, but not
   `policy-deps/`. A binding inside the project must be ignored (here, by `.gitignore`).
3. **The stub is linted by the policy it loads.** Double-quoted output was rewritten by `--fix`.
   It is now single-quoted, and rewrites are caught as drift (ADR 0005).
4. **Two upstream autofix bugs** produce invalid or lossy code; see [UPSTREAM.md](UPSTREAM.md)
   (U1 is fixed upstream in a release this repo can't use yet; U2 is still present).
5. **All three TOML parsers accept TOML 1.1 syntax**, although RFC-C says TOML 1.0 (ADR 0004,
   open question).

## Known limitations and residual risks

- **Platforms:** verified only on Linux (kernel 6.18, local filesystem, container). macOS, Windows and network
  filesystems are untested. Windows drive and UNC rejection is covered by syntax fixtures only.
  `link()`/`rename()` semantics and symlink permissions on Windows have not been exercised.
- **Race window:** between the compare and the `rename()` that replaces an owned output, a third
  party can still write. No portable compare-and-swap exists; the window is one syscall.
- **Stale locks** need manual removal by design (ADR 0006).
- **Bindings:** only explicit relative paths (`policy-deps/` symlink). npm, pnpm and Yarn bindings
  are not built (C3).
- **Reload:** tools must re-run `configsrc sync`; there is no watch mode.
- **Offline:** network independence is shown by static import analysis, not by a network-namespace
  sandbox.
- **Native ports are exact only on what was measured:** on ESLint v10.16.0's own tests for the
  core rules, the ports over-report on no snippet and miss on 192, and 2 more get their one report on
  another line than ESLint's (`native/neostandard/upstream-gaps.yml`; the 46 over-reports found first
  were fixed in milestone D1, ADR 0020 note of 2026-12-22). The same oracle reads the tests of
  eslint-plugin-n v18.2.2, eslint-plugin-promise v7.3.0 and ESLint Stylistic v5.10.0 for their 18
  ported rules: no over-reports, 5 misses (`n/no-path-concat`'s static evaluation of path strings).
  The 12 Stylistic ports check dprint output, so they are compared on the snippets as dprint formats
  them: 1,433 snippets, 119 of them still reported by ESLint, all alike.
  The comment sweep (`native/tools/rule-tests.js --comments`) puts a block or a line comment
  between two tokens of every rule-test case (24,651 variants; formatted ports' variants as dprint
  formats them). On the ports as they were, it found 79 over-reports in 8 ports, 676 misses and 119
  `line` differences (U18 aside, below); now no port reports what ESLint does not except for
  U18 (fixes: `nthChild` counted a comment,
  text tests allowed whitespace only, and a comment regex could span code, which the real corpus
  caught). 184 misses and 139 `line` differences in 28 ports are counted in `comment-gaps.yml`:
  ports that compare source text, spacing checks next to a comment, and reports at a node's start
  where ESLint reports at a later token. It also found U18: tree-sitter ends a statement or class
  member at a line break after `let`, `static`, `get`, `set` or `await`, so a port sees no
  declaration or member there and over-reports: 17 variants, recorded as `engine defect`. The
  rule tests record 52 more snippets in `native/neostandard/rule-divergences.yml`: 12 open misses
  (each a gap its port's note states), 39 engine defects (22 that tree-sitter cannot parse,
  UPSTREAM.md U16; 17 from U18) and 1 accepted; and
  30 of 89 shipped ports have no finding on the real corpus. `no-lone-blocks--script` reports
  `.cjs` cases that neostandard's ESLint does not (UPSTREAM.md U15): the maintainer chose
  Node.js's script semantics for `.cjs` files, so this is an accepted improvement.
- **Scale:** limits are tested at their boundaries. Performance on large graphs has not been
  measured.

## Reproduce

Tool versions used for this report:

| Tool | Version |
|---|---|
| Node.js / npm | 22.23.5 / 10.9.9 |
| ESLint | 9.39.5 |
| neostandard | 0.14.0-next.1 |
| eslint-plugin-unicorn / @stylistic/eslint-plugin | 64.0.0 / 5.10.0 |
| smol-toml | 1.9.1 |
| vscode-langservers-extracted | 4.10.0 |
| TypeScript | 6.0.3 |
| Go / go-toml | 1.24.7 / v2.4.3 |
| Rust / toml crate | 1.97.0 / 0.9.12 |

```bash
npm ci                                   # repository root
cd configsrc && npm ci
npm run check                            # eslint + tsc
npm run test:unit                        # 86 tests: conformance, filesystem, boundaries
npm run test:integration                 # 9 tests: real ESLint parity
npm run test:lsp                         # 2 tests: real vscode-eslint server
npm run demo                             # narrated end-to-end run in a temp directory
(cd sdk/go && go vet ./... && go test ./...)
(cd sdk/rust && cargo test && cargo clippy --all-targets -- -D warnings)
```

Last run (2026-12-15): `npm test` 162/162 (unit, native and conformance) · integration 9/9 · LSP 2/2 · `npm run stress` in `native/` passes · Go ok · Rust ok · lint and tsc
clean · parent repository `npm test` clean.

**Rollback:** the prototype is self-contained in `configsrc/`. Removing that directory and the two
`configsrc/**` ignore entries (root `eslint.config.js`, `.knip.jsonc`) restores the repository. In a
consumer project: `configsrc clean --all` (removes unchanged owned outputs, and the state file once
nothing is owned), then delete `.config-src`. Edited outputs are kept and reported (exit 1).
