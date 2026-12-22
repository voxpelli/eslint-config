# Proposal: what it takes to move fully past ESLint

**Status:** 📝 analysis and proposal, 2026-12-16. Nothing here changes a distribution, a ledger
or the SPEC. Every claim carries one of these labels:

- **measured**: run in this repository, with the command or file named
- **read**: taken from another project's docs or source, not run
- **scouted**: a heuristic grep classification of rule source (see [Method](#method))
- **proposal**: an idea, not built

**Decided since (2026-12-16, [ADR 0021](../../adr/0021-post-eslint-direction.md)):** no
all-in-one linter (oxlint, Biome) becomes an engine, so the oxlint counts below are data, not a
recommendation. The other decisions:

- Scope and control flow: measure tsc first, then a spike of our own.
- Documented approximation replaces exact agreement, once the ledger supports it.
- voxpelli aims for full parity eventually.
- Each distribution ships its own command.
- The first release covers JavaScript and TypeScript.
- The work is split into separate repositories later.

The next steps at the end follow these decisions.

## Summary

The native distributions remove ESLint rule by rule, and only where another engine agrees with
ESLint exactly (ADR 0010). That works for neostandard: 33 of its 154 rules were left (32 since a
filtered TypeScript checker took `no-undef`, ADR 0022), 16 of them needing scope or control-flow
analysis, which ast-grep does not have. It does not scale to
`@voxpelli/eslint-config`: 491 of 615 rules are left, 463 of them from plugins, and 325 from
eslint-plugin-unicorn alone. Hand-writing ast-grep ports for those is not a plan.

Moving fully past ESLint needs three things this setup does not have yet:

1. **A semantic engine** for scope, control flow and regular expressions. On paper oxlint covers
   most of the residual, but it is another all-in-one linter, and ADR 0021 rules those out. tsc is
   measured first, then a spike of our own.
2. **A platform**, not just rules: autofix, one runner and reporter, editor
   integration, every file kind, and a way for consumers to adjust options. All of these exist in
   ESLint today, and each one this setup lacks is a regression for its users. Suppression comments
   are not one of them: a consumer moves each comment to the new owner's own form, and both
   engines point at the comments to move (measured, below).
3. **ESLint as a permanent oracle for maintainers**, even after consumers stop running it. The
   whole method rests on comparing with ESLint, and on a corpus that decides what "exact" means.

## Where things stand (measured)

| Distribution | Rules | ast-grep | dprint | tsc | Still ESLint |
|---|---|---|---|---|---|
| neostandard-native | 154 | 89 | 32 | 1 | 32 |
| voxpelli-nostyle-native | 563 | 75 | 0 | 7 | 481 |
| voxpelli-native | 615 | 85 | 32 | 7 | 491 |

Rules are counted only where enabled; the 325 unicorn rules match `eslint --print-config` for
`voxpelli()` exactly (scouted, confirmed by the scout against the effective config). Nothing has
moved for `.jsx` or TypeScript files, `package.json` (eslint-plugin-package-json) or mocha test
files: those keep the full upstream ESLint config (ADR 0016).

## What is left, by the analysis it needs

### neostandard's 33 (scouted, before `no-undef` moved)

| Need | Rules | Count |
|---|---|---|
| Scope analysis | `no-class-assign`, `no-const-assign`, `no-func-assign`, `no-import-assign`, `no-redeclare`, `no-undef`, `no-unmodified-loop-condition`, `no-unused-vars`, `no-use-before-define`, `prefer-const`, `no-obj-calls` | 11 |
| Control flow | `array-callback-return`, `constructor-super`, `no-this-before-super`, `no-unreachable`, `n/process-exit-as-throw` | 5 |
| Regular expressions | `no-invalid-regexp`, `no-misleading-character-class`, `no-useless-backreference` | 3 |
| Formatter conflict | `@stylistic/generator-star-spacing`, `@stylistic/yield-star-spacing`, `@stylistic/indent`, `@stylistic/no-tabs` | 4 |
| Approximate ast-grep candidates | `no-dupe-keys`, `no-fallthrough`, `no-irregular-whitespace`, `no-unexpected-multiline`, `no-useless-escape` | 5 |
| Other | `no-dupe-args`, `no-dupe-class-members`, `no-loss-of-precision`, `n/no-deprecated-api`, `unicode-bom` | 5 |

`n/process-exit-as-throw` reports nothing on ESLint 10 (UPSTREAM.md U9).

### voxpelli's 491, by plugin (scouted)

| Plugin | Left | Main need (scouted) |
|---|---|---|
| unicorn | 325 | mostly scope lookups and source text (two scouts disagreed on the split, so no numbers here). Measured from rule metadata: 190 autofixable, 143 with suggestions, 68 with options, 1 declares it needs type checking |
| regexp | 60 | all parse regular expressions |
| core | 28 | as for neostandard, plus `no-console`, `func-style`, `prefer-destructuring` and others only voxpelli enables |
| jsdoc | 28 | 23 parse JSDoc comments |
| n | 15 | 5 read `package.json` or resolve modules, 5 scope |
| security | 13 | 7 syntax, 4 scope |
| promise | 10 | 7 syntax |
| @stylistic | 7 | formatting, set differently from neostandard |
| perfectionist | 4 | sorting, with fixes |
| es-x | 1 | syntax |

The scouts' categories are heuristic (see [Method](#method)). Measured from rule metadata for 486 of
the 491 (five nested `n/` names not resolved): 261 are autofixable, 163 offer suggestions, 153
take options, and one declares that it needs type checking. Every fix and option is part of what a
replacement has to match.

## The engines, compared

| | ast-grep | polint | oxlint | tsc | dprint |
|---|---|---|---|---|---|
| Analysis | syntax tree, patterns | scope and references, module graph; no syntax tree | syntax, scope, control flow, regex (read) | types, some scope diagnostics | layout |
| Rules shipped | none; we write YAML ports | none; Rust packs per repository | native core, unicorn, jsdoc, promise, node and import rules, among others (read) | fixed diagnostics | fixed |
| Existing ESLint plugins | no | no | `jsPlugins`, alpha (read) | no | no |
| How a preset ships rules | YAML in a package, via `utilDirs` and our layer generator | Rust crate, compiled with cargo by each consumer (measured) | config file plus npm plugins (read) | `tsconfig` | config |
| Measured here | 89 exact ports | 4 of 6 scope rules exact (below) | not run | 3 exact, 4 covers, 8 partial (`no-undef` close in code once its mapping was fixed) | 32 rules |

### polint, measured

[The experiment](../../../native/experiments/polint/README.md) rebuilt six scope rules on polint
0.6.2's facts. Four agree exactly with ESLint on fixtures and the real corpus: `no-const-assign`
(20/20), `no-class-assign` (1/1), `no-func-assign` (48/48) and `no-global-assign` (32/32).
`no-import-assign` misses a write to a namespace member, which the facts record as a plain read.
`no-redeclare` reports `catch (e) { var e }`, which Annex B allows, because the facts do not tell a
catch parameter from a function parameter.

It would make the copied shadow guard unnecessary for ports that need only scope plus a name. The
CLI ships prebuilt for Linux and macOS (we built it from source, the heavier route), but each
consumer would still compile the Rust rule pack with cargo (Rust 1.95 or newer) and keep a cache (1.6 GB
for our 5,211-file corpus),
and polint has no syntax tree for ports that also need shape. Its fit is repository policy, which
is its stated purpose, not a preset that replaces ESLint.

### oxlint, read only

A scout read oxlint's generated rule list (eslint-plugin-oxlint 1.96.0, 2026-11-30) and matched it
by rule name. Options and behaviour were not compared.

- **neostandard residual:** 26 of 33 exist natively, among them every scope rule above, the
  control-flow rules except `n/process-exit-as-throw`, and the five approximate candidates.
  `no-undef` is in oxlint's nursery. Not native: 4 `@stylistic` rules, `n/no-deprecated-api`,
  `n/process-exit-as-throw` and `no-dupe-args`. Spot-checked by hand in the generated list for ten
  names, all as the scout reported.
- **voxpelli residual:** 181 of 491 exist natively (core 28, unicorn 125, jsdoc 16, promise 10,
  n 2). Not native: unicorn 200, regexp 60, security 13, jsdoc 12, n 13, `@stylistic` 7,
  perfectionist 4, es-x 1. The non-native plugins could run unmodified through `jsPlugins`, which
  its docs describe as alpha: scope and code-path APIs are supported, rules that need type
  information are not.
- **Our own ports:** 72 of the 89 rules neostandard-native moves to ast-grep also exist natively
  in oxlint. The other 17 are the 12 formatted `@stylistic` checks, `camelcase`, `no-octal`,
  `no-octal-escape`, `no-undef-init` and `n/no-callback-literal`.

If oxlint agreed exactly with ESLint on these rules, most of our hand-written ports would be
redundant, and the scope workarounds of the last rounds with them. That is the one result here
that could change the direction of the native work. ADR 0021 decided against it: oxlint is another
all-in-one linter, so these counts stay as data and are not measured.

## Platform gaps

| Gap | Evidence | Why it matters |
|---|---|---|
| **Suppression comments: a migration step, not a gap** | measured on a two-line fixture: `// eslint-disable-next-line no-control-regex` no longer suppresses the ast-grep port, and `// ast-grep-ignore: no-control-regex` does. The residual ESLint of both neostandard and voxpelli reports the old comment as an unused directive (a warning by default, an error with `--report-unused-disable-directives-severity error`), and ast-grep reports unused `ast-grep-ignore` comments (read in `crates/config/src/combined.rs`). `configsrc/src/core/paths.js` line 7 is a real instance | A consumer upgrading sees a new finding and a warning naming the comment to move. Translating `eslint-disable` comments is not needed; the move is the consumer's, as for any engine change |
| **Autofix** | measured: 25 of the 89 rules moved to ast-grep are autofixable in ESLint and 13 have suggestions; none of the 92 port files has a `fix:`. 11 of the 25 are `@stylistic` rules that check what dprint leaves behind, so formatting does not fix their findings either (738 `spaced-comment`, 288 `quotes` on formatted code); 14 are core rules (`eqeqeq`, `no-var`, `object-shorthand`, `yoda`, `one-var`, …) | `--fix` stops fixing all 25 |
| **One runner and one report** | measured earlier: ast-grep's default report reprints the source line per finding (UPSTREAM.md U11) | Consumers would run four tools and read four formats (STATUS proposal) |
| **File kinds** | measured: no rule moved for `.jsx`, `.ts`, `.tsx`, `.mts`, `.cts`, `package.json` or mocha's test globs | The preset lints all of them today |
| **Editor integration** | read and run: `ast-grep lsp` (0.51.4) serves diagnostics with a quick fix per finding that has a `fix:` and a fix-all action; `dprint lsp` only formats, with no diagnostics. ConfigSrc's LSP serves `.config-src` only | One squiggle source per engine, with different fixes and suppressions |
| **Consumer overrides** | read: ast-grep can change a rule's severity per run (`--error`, `--warning`, `--off` with a rule id) or in the rule file, but `sgconfig.yml` has no extends and no severity key, so a consumer cannot switch off an inherited rule in config. Options cannot be changed without a new rule. Our layer generator does it for distributions (ADR 0013, 0014), not for an end user. Measured in the ledgers: 3 voxpelli rules stay in ESLint only because the layer sets them differently | The commonest ESLint customisation has no native equivalent |
| **Syntax errors** | measured: on a file that does not parse, ast-grep exits 0 with no finding (its tree-sitter parser recovers); dprint fails with the parse error, and so does tsc with the no-style layer's `tsconfig.json` (TS1005). ESLint cannot parse 85 corpus files; polint reported parse errors in 2 | Every distribution reports a parse error today, but only as a side effect of a formatter or a type checker; a runner must make it a first-class finding |
| **Exactness is corpus-relative** | measured over the last two rounds: fixtures for edge cases and documented gaps found 15 shipped "exact" ports that differed from ESLint (5, then 10); the real corpus showed none of them | "Exact" is only as good as the corpus |
| **Speed** | measured, not like-for-like: on `configsrc/src`, the 89 ast-grep ports take about 0.11 s and the full ESLint config 3.3 s. dprint caches per file (incremental by default, read); ast-grep `scan` has no documented result cache | The usual reason to leave ESLint; a fair number needs the runner and the whole native stack |

## Brainstorm

### Adversarial: what breaks first

- A consumer upgrades and gets errors on lines their `eslint-disable` comments covered, until they
  move each comment to `ast-grep-ignore`. The residual ESLint names each one as unused, but only
  as a warning by default, so a consumer who ignores warnings learns of it from the new errors.
- `--fix` in CI or a pre-commit hook silently does less.
- A port is exact on our corpus but not on a consumer's code. Fixtures found 15 such ports in the
  last two rounds; the real corpus showed none of them.
- Four engines, each pinned per distribution: the lockfile digests (ADR 0016) make every
  bump re-run the evidence, which takes minutes per distribution.
- The voxpelli residual keeps growing: unicorn alone exports 399 rules and adds more each major
  release. Ports cannot keep up by hand.

### Aspirational: what "done" looks like

- One command, `standard`-style, that runs every engine on every file kind and prints one report
  with one exit code, `--fix` included.
- Every rule of the preset is owned by an engine that agrees with ESLint exactly, on the fixtures,
  a real corpus and the upstream rule tests.
- ESLint is a dev dependency of the distribution's maintainers only, run in their CI to keep the
  evidence fresh, never installed by consumers.
- Each suppression is written in the owning engine's own form, and stale ones are reported by
  whichever engine no longer needs them.

### Opportunistic: cheap moves with large effect

- **Measure tsc** on the 16 scope and control-flow rules with the existing differential. tsc is
  already an engine here, so this needs no install.
- **Use upstream rule tests as fixtures.** ESLint's and each plugin's `RuleTester` cases state
  valid and invalid code per rule. Running them through every engine gives a corpus that already
  contains the edge cases we found one by one.
- **Document the suppression move** in the distribution's upgrade notes: which rule ids moved,
  and that `// eslint-disable-next-line <id>` becomes `// ast-grep-ignore: <id>`. No translation
  layer: ESLint and ast-grep already report the stale comments.
- **Add `fix:` to the 14 fixable core ports** whose ESLint fix is a plain rewrite (`no-var`,
  `yoda`, `object-shorthand`), and measure the fixed output against ESLint's. The 11 `@stylistic`
  ones need fixes too, since dprint leaves their findings in place.
- **Use the dependents list** in `dependents-data/` as a second real corpus: code that actually
  uses this preset.

### Visionary: where this could go

- **ConfigSrc owns the policy, engines are interchangeable.** A rule id maps to an owner per file
  kind, with the evidence that justified it, as the ledgers already do. Adding an engine, or
  polint for repository policy, is a change of owner backed by a new
  differential, not a rewrite.
- **Evidence as a published artefact.** The distribution ships its ledger and evidence, so a
  consumer can see why a rule left ESLint and on what corpus.
- **Policy rules next to style rules.** polint for what only one repository
  knows, wired through the same `.config-src`, so local policy sits beside the shared preset.

## Specification: what a complete post-ESLint setup needs

Each item is a requirement, with what would show it is met.

1. **Coverage:** every enabled rule of the preset has an owner per file kind, or is dropped by an
   explicit maintainer decision recorded in the ledger. *Met when* the ledger has no `eslint`
   owners for any file kind the preset lints.
2. **Measured agreement:** each owner agrees with ESLint on fixtures, the real corpus and the
   upstream `RuleTester` cases, per (file, line). Any difference is documented by class, pinned by a
   fixture and recorded with its numbers (ADR 0021). *Met when* the evidence for every owned rule
   includes all three, and the differential runs them.
3. **Suppressions:** every owner has its own suppression comment and reports stale ones, and an
   `eslint-disable` comment left for a moved rule is reported. No translation between engines.
   *Met when* a fixture with both comment forms for every moved rule shows the new form suppressing
   and the old form reported as unused.
4. **Fixes:** every ESLint autofix of a moved rule has an equivalent in its owner, or the ledger
   records that it is dropped. *Met when* `--fix` output matches ESLint's on the corpus, rule by
   rule.
5. **One entry point:** one command runs every owner over every file kind, with one report format
   and one exit code. *Met when* the runner's report passes the same contract tests as
   `check --json` (ADR 0017).
6. **Editor:** one language server (or one per engine, configured by the distribution) shows every
   finding with its fix. *Met when* a smoke test like the existing LSP one shows a finding from
   each engine.
7. **Consumer overrides:** a consumer can change one rule's severity or options, and the change
   reaches the owning engine. *Met when* a layer of one consumer setting goes through the same
   generator as a distribution layer.
8. **Parse errors:** a file that does not parse is reported as a parse error by the runner, not
   only as a side effect of dprint or tsc. *Met when* the 85 unparsable corpus files each produce
   one parse-error finding in every distribution.
9. **Oracle:** ESLint stays in the maintainers' toolchain and its evidence is re-measured on every
   engine or plugin bump. *Met when* CI re-runs the differential on dependency updates.

## Proposed next steps

1. ~~**Measure tsc** on neostandard's 16 scope and control-flow rules.~~ Measured
   ([experiment](../../../native/experiments/tsc/README.md)):
   - Exact on three rarely firing rules.
   - Close on `no-unused-vars`, matched by name: 118 of 121 real findings, and 240 to 246 of 246
     on the fixtures.
   - Partial or nothing on the rest, among them `prefer-const` (2,480 findings), which has no
     TypeScript diagnostic.
   - 96% of tsc's output on the real corpus was unrelated to these rules.

   Working default: tsc owns rules only in layers that already type-check (ADR 0021 note).
2. **Spike our own scope and control-flow analysis** for what tsc does not cover, partly to learn
   what is actually needed, and whether it could host rules like unicorn's.
   - Scope part done ([experiment](../../../native/experiments/scope/README.md)): a model of
     about 440 lines over TypeScript's parser.
   - It matches ESLint exactly on `prefer-const` (2,437 real findings), `no-redeclare` (133) and
     `no-use-before-define` (40). None of them needed types or control flow.
   - Control flow is next.
3. **Add the `approximate` owner status** to the ledger. Then present each of the six approximate
   candidates with its differences, for a decision rule by rule.
4. **TypeScript:** a ledger from neostandard's `ts: true` config, and one port measured on the
   corpus's 357 TypeScript sources.
5. **Suppressions as migration:** a fixture with both comment forms for every moved rule (one is
   measured), and the upgrade notes listing the comments to move.
6. **Import upstream `RuleTester` cases** as fixtures for the rules already owned.
7. **Add fixes** to the 25 fixable ports, measured against ESLint's output.
8. Keep **polint** in view for repository policy, not for the preset.

## Method

Five scouts (small background agents) grepped rule sources in `node_modules` and read oxlint's
generated rule list; their tables are summarised above, not copied. The two unicorn scouts used
different methods and disagree on categories (one tags 54 of its half as needing types, the other
9), so unicorn's split is not given; the flag counts come from rule metadata instead. The scout for
the other plugins finished partly: its jsdoc flags and 16 regexp rows were not verified. The categories come from
signals in the source (`getScope`, `onCodePath`, regexpp imports, JSDoc parsers, `parserServices`,
`package.json` reads), followed through helper imports, so they over-count where a helper is
imported but not used for the rule at hand. A sixth scout, on platform gaps, was stopped after a
runaway command filled the disk; its questions were measured directly instead (suppressions,
autofix, file kinds, parse errors); a second, read-only platform scout then answered editor
integration, caching, option variance, overrides and speed.

## Related open neostandard issues

Read 2026-12-16 from neostandard's open issue list, as context; nothing is filed or commented.

- **Globals:** neostandard#131 (opt out of the Node.js globals; remove `document`, `navigator`
  and `window`, kept from `standard`) and neostandard#130 (`globals.nodeBuiltin` for ES
  modules). They decide what `no-undef` means, whichever engine owns it. ROADMAP tracks the
  choice.
- **Other engines:** neostandard#77 (Biome), neostandard#221 (an oxlint-based config) and
  neostandard#264 (`deno lint`). ADR 0021 rules out all-in-one linters as engines here; these
  issues ask for configs for them, which is a different question.
- **A command:** neostandard#205 (a neostandard CLI) and neostandard#170 (a GitHub Action). ADR
  0021's command per distribution is the same shape.
- **TypeScript:** neostandard#248 (more TypeScript rules) and neostandard#288 (rules for `.d.ts`
  files), next to ROADMAP's question on how ast-grep ports serve TypeScript.
- **Why not ESLint alone:** neostandard#368 asks this directly.
