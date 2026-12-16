# Proposal: what it takes to move fully past ESLint

**Status:** 📝 analysis and proposal, 2026-12-16. Nothing here changes a distribution, a ledger
or the SPEC. Every claim carries one of these labels:

- **measured**: run in this repository, with the command or file named
- **read**: taken from another project's docs or source, not run
- **scouted**: a heuristic grep classification of rule source (see [Method](#method))
- **proposal**: an idea, not built

## Summary

The native distributions remove ESLint rule by rule, and only where another engine agrees with
ESLint exactly (ADR 0010). That works for neostandard: 33 of its 154 rules are left, and most of
those need scope or control-flow analysis, which ast-grep does not have. It does not scale to
`@voxpelli/eslint-config`: 491 of 615 rules are left, 463 of them from plugins, and 325 from
eslint-plugin-unicorn alone. Hand-writing ast-grep ports for those is not a plan.

Moving fully past ESLint needs three things this setup does not have yet:

1. **A semantic engine** for scope, control flow and regular expressions, with a large existing
   rule set. On paper, oxlint is the only candidate that covers most of the residual. It is not
   measured here.
2. **A platform**, not just rules: suppression comments, autofix, one runner and reporter, editor
   integration, every file kind, and a way for consumers to adjust options. All of these exist in
   ESLint today, and each one this setup lacks is a regression for its users.
3. **ESLint as a permanent oracle for maintainers**, even after consumers stop running it. The
   whole method rests on comparing with ESLint, and on a corpus that decides what "exact" means.

## Where things stand (measured)

| Distribution | Rules | ast-grep | dprint | tsc | Still ESLint |
|---|---|---|---|---|---|
| neostandard-native | 154 | 89 | 32 | 0 | 33 |
| voxpelli-nostyle-native | 563 | 75 | 0 | 7 | 481 |
| voxpelli-native | 615 | 85 | 32 | 7 | 491 |

Rules are counted only where enabled; the 325 unicorn rules match `eslint --print-config` for
`voxpelli()` exactly (scouted, confirmed by the scout against the effective config). Nothing has
moved for `.jsx` or TypeScript files, `package.json` (eslint-plugin-package-json) or mocha test
files: those keep the full upstream ESLint config (ADR 0016).

## What is left, by the analysis it needs

### neostandard's 33 (scouted)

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
| unicorn | 325 | scope 128, tokens or source text 96, type information (mostly optional, via helpers) 63, syntax 26, filenames or files 8, control flow 3, regex 1. 189 autofixable, 140 with suggestions |
| regexp | 60 | all parse regular expressions |
| core | 28 | as for neostandard, plus `no-console`, `func-style`, `prefer-destructuring` and others only voxpelli enables |
| jsdoc | 28 | 23 parse JSDoc comments |
| n | 15 | 5 read `package.json` or resolve modules, 5 scope |
| security | 13 | 7 syntax, 4 scope |
| promise | 10 | 7 syntax |
| @stylistic | 7 | formatting, set differently from neostandard |
| perfectionist | 4 | sorting, with fixes |
| es-x | 1 | syntax |

The scouts' categories are heuristic (see [Method](#method)). For example, unicorn's "scope" counts
`getStaticValue` from its helpers, and its type-information helpers fall back when no type
checker is present.

## The engines, compared

| | ast-grep | polint | oxlint | tsc | dprint |
|---|---|---|---|---|---|
| Analysis | syntax tree, patterns | scope and references, module graph; no syntax tree | syntax, scope, control flow, regex (read) | types, some scope diagnostics | layout |
| Rules shipped | none; we write YAML ports | none; Rust packs per repository | native core, unicorn, jsdoc, promise, node and import rules, among others (read) | fixed diagnostics | fixed |
| Existing ESLint plugins | no | no | `jsPlugins`, alpha (read) | no | no |
| How a preset ships rules | YAML in a package, via `utilDirs` and our layer generator | Rust crate, compiled with cargo by each consumer (measured) | config file plus npm plugins (read) | `tsconfig` | config |
| Measured here | 89 exact ports | 4 of 6 scope rules exact (below) | not run | 3 exact, 4 covers, 8 partial | 32 rules |

### polint, measured

[The experiment](../../../native/experiments/polint/README.md) rebuilt six scope rules on polint
0.6.2's facts. Four agree exactly with ESLint on fixtures and the real corpus: `no-const-assign`
(20/20), `no-class-assign` (1/1), `no-func-assign` (48/48) and `no-global-assign` (32/32).
`no-import-assign` misses a write to a namespace member, which the facts record as a plain read.
`no-redeclare` reports `catch (e) { var e }`, which Annex B allows, because the facts do not tell a
catch parameter from a function parameter.

It would make the copied shadow guard unnecessary for ports that need only scope plus a name. But
each consumer would compile a Rust pack with cargo (Rust 1.95 or newer) and keep a 1.6 GB cache,
and polint has no syntax tree for ports that also need shape. Its fit is repository policy, which
is its stated purpose, not a preset that replaces ESLint.

### oxlint, read only

A scout read oxlint's generated rule list (eslint-plugin-oxlint 1.96.0, 2026-11-30) and matched it
by rule name. Options and behaviour were not compared.

- **neostandard residual:** 26 of 33 exist natively, among them every scope and control-flow rule
  above and the five approximate candidates. `no-undef` is in oxlint's nursery. Not native:
  4 `@stylistic` rules, `n/no-deprecated-api`, `n/process-exit-as-throw` and `no-dupe-args`.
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
that could change the direction of the native work, so measuring it is the first proposal below.

## Platform gaps

| Gap | Evidence | Why it matters |
|---|---|---|
| **Suppression comments** | measured: `configsrc/src/core/paths.js` line 7 has `// eslint-disable-next-line no-control-regex`. That rule moved to ast-grep, which reports line 8 as an error, because ast-grep reads only its own `ast-grep-ignore` comments. The differential ignores inline disables by design, so it never showed this | Every consumer with an `eslint-disable` for a moved rule gets new errors on upgrade |
| **Autofix** | measured: 25 of the 89 rules moved to ast-grep are autofixable in ESLint and 13 have suggestions; none of the 92 port files has a `fix:`. 11 of the 25 are `@stylistic` rules checked on dprint's output, so formatting fixes them; the other 14 are core rules (`eqeqeq`, `no-var`, `object-shorthand`, `yoda`, `one-var`, …) | `--fix` stops fixing them |
| **One runner and one report** | measured earlier: ast-grep's default report reprints the source line per finding (UPSTREAM.md U11) | Consumers would run four tools and read four formats (STATUS proposal) |
| **File kinds** | measured: no rule moved for `.jsx`, `.ts`, `.tsx`, `.mts`, `.cts`, `package.json` or mocha's test globs | The preset lints all of them today |
| **Editor integration** | read: ast-grep and dprint have editor integrations of their own, tsc has tsserver; ConfigSrc's LSP serves `.config-src` only | One squiggle source per engine, with different fixes and suppressions |
| **Consumer overrides** | proposal: ESLint lets a consumer change one rule's options or severity in its own config. A layer generator does that for distributions (ADR 0013, 0014), not for an end user | The commonest ESLint customisation has no native equivalent |
| **Syntax errors** | measured: on a file that does not parse, ast-grep exits 0 with no finding (its tree-sitter parser recovers), and dprint fails with the parse error. ESLint cannot parse 85 corpus files; polint reported parse errors in 2 | While ESLint runs the residual rules it still reports parse errors. Without it, only a distribution with dprint does: the no-style layer would pass a broken file |
| **Exactness is corpus-relative** | measured over the last two rounds: fixtures for edge cases and documented gaps found 15 shipped "exact" ports that differed from ESLint (5, then 10); the real corpus showed none of them | "Exact" is only as good as the corpus |
| **Speed** | not measured | The usual reason to leave ESLint; we have no number for the native stack against ESLint |

## Brainstorm

### Adversarial: what breaks first

- A consumer upgrades and gets errors on lines their `eslint-disable` comments covered. Measured
  in this repository's own code.
- `--fix` in CI or a pre-commit hook silently does less.
- A port is exact on our corpus but not on a consumer's code. Fixtures found 15 such ports in the
  last two rounds; the real corpus showed none of them.
- oxlint is adopted for its coverage, and its unicorn rules differ from the JS plugin's in options
  or messages. Matching by name is not matching by behaviour.
- Four engines (five with oxlint), each pinned per distribution: the lockfile digests (ADR 0016) make every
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
- Suppression comments keep working, whichever engine owns the rule.

### Opportunistic: cheap moves with large effect

- **Measure oxlint** with the existing differential: one adapter, like the polint comparison. If
  most of the 72 overlapping ports and the 26 neostandard residual rules are exact, the native
  distributions become "oxlint plus dprint plus a few ports", not "89 ports".
- **Use upstream rule tests as fixtures.** ESLint's and each plugin's `RuleTester` cases state
  valid and invalid code per rule. Running them through every engine gives a corpus that already
  contains the edge cases we found one by one.
- **Translate suppressions.** For moved rules, a generated ast-grep rule (or the runner) can read
  `eslint-disable-next-line <id>` and drop the matching finding. Or report the comment as stale,
  as ESLint's `reportUnusedDisableDirectives` does.
- **Add `fix:` to the 14 fixable core ports** whose ESLint fix is a plain rewrite (`no-var`,
  `yoda`, `object-shorthand`), and measure the fixed output against ESLint's.
- **Use the dependents list** in `dependents-data/` as a second real corpus: code that actually
  uses this preset.

### Visionary: where this could go

- **ConfigSrc owns the policy, engines are interchangeable.** A rule id maps to an owner per file
  kind, with the evidence that justified it, as the ledgers already do. Swapping ast-grep for
  oxlint, or adding polint for repository policy, is a change of owner backed by a new
  differential, not a rewrite.
- **Evidence as a published artefact.** The distribution ships its ledger and evidence, so a
  consumer can see why a rule left ESLint and on what corpus.
- **One suppression vocabulary.** A ConfigSrc-level ignore comment, translated to each engine's,
  with stale-suppression reporting across all of them.
- **Policy rules next to style rules.** polint (or oxlint's plugins) for what only one repository
  knows, wired through the same `.config-src`, so local policy sits beside the shared preset.

## Specification: what a complete post-ESLint setup needs

Each item is a requirement, with what would show it is met.

1. **Coverage:** every enabled rule of the preset has an owner per file kind, or is dropped by an
   explicit maintainer decision recorded in the ledger. *Met when* the ledger has no `eslint`
   owners for any file kind the preset lints.
2. **Exactness:** each owner agrees with ESLint on fixtures, the real corpus and the upstream
   `RuleTester` cases, per (file, line). *Met when* the evidence for every owned rule includes all
   three, and the differential runs them.
3. **Suppressions:** an `eslint-disable` comment for a moved rule still suppresses that rule's
   findings, or is reported as needing a change. *Met when* a fixture of disable comments, one per
   moved rule, produces the same findings as under ESLint.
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
8. **Parse errors:** a file that does not parse is reported, whichever engines run, with or
   without a formatter. *Met when* the 85 unparsable corpus files each produce an error in every
   distribution, the no-style layer included.
9. **Oracle:** ESLint stays in the maintainers' toolchain and its evidence is re-measured on every
   engine or plugin bump. *Met when* CI re-runs the differential on dependency updates.

## Proposed next steps

1. **Measure oxlint** on the 26 neostandard residual rules and the 72 overlapping ports with the
   differential (needs approval to install it). This decides whether the port work continues.
2. **Fix the suppression gap** before anything ships: a fixture of disable comments, then a
   translation or a stale-comment report.
3. **Import upstream `RuleTester` cases** as fixtures for the rules already owned.
4. **Add fixes** to the 14 fixable core ports, measured against ESLint's output.
5. Keep **polint** in view for repository policy, not for the preset.

## Method

Five scouts (small background agents) grepped rule sources in `node_modules` and read oxlint's
generated rule list; their tables are summarised above, not copied. The categories come from
signals in the source (`getScope`, `onCodePath`, regexpp imports, JSDoc parsers, `parserServices`,
`package.json` reads), followed through helper imports, so they over-count where a helper is
imported but not used for the rule at hand. A sixth scout, on platform gaps, was stopped after a
runaway command filled the disk; its questions were measured directly instead (suppressions,
autofix, file kinds).
