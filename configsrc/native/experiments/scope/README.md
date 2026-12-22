# Experiment: our own scope analysis

**Status:** ✅ graduated 2026-12-22 ([ADR 0024](../../../docs/adr/0024-scope-owner.md)). The model
and rules are now `native/neostandard/scope/` (`model.js`, `rules.js`), run by
`native/neostandard/scope.js`. Their evidence is `native/tools/scope-evidence.js` →
`native/evidence/scope.json`, and their fixtures are `native/fixtures/scope/`. This page is the
spike's record. It was measured 2026-12-16 for
[ADR 0021](../../../docs/adr/0021-post-eslint-direction.md) point 2. `results.json` is its last
run of the spike's `compare.mjs`, which the evidence tool replaced.

## Question

tsc has no diagnostic for `prefer-const`, the residual rule that fires most, and only partial
ones for `no-redeclare` and `no-use-before-define` ([tsc experiment](../tsc/README.md)). How
much scope analysis do these three rules actually need, and can a small model of our own match
ESLint exactly?

## What was built

- **`scope.mjs`** (about 440 lines; now `neostandard/scope/model.js`): a scope model over TypeScript's parser. It uses
  `createSourceFile` only: no program, no type checker and no lib globals. TypeScript is already
  an engine here, and its parser also reads TypeScript files, which ADR 0021 point 6 needs.
- **`rules.mjs`** (about 330 lines; now `neostandard/scope/rules.js`): the three rules with neostandard's options.
  - The rules are ported from ESLint 10's rule source (MIT), and one resolution rule from
    eslint-scope (BSD-2-Clause).
  - Neither is imported at run time; the file headers carry the attribution.
- **`compare.mjs`** (replaced by `tools/scope-evidence.js`): compared each rule with ESLint per rule, as multisets of (file, line).
  - It runs on three corpora:
    - the differential's fixtures;
    - three fixture files of this spike (`fixtures/`), which add cases the shared fixtures
      lacked;
    - 5,110 real files from the lockfile-pinned `node_modules`.
  - ESLint lints each file as a module, or as CommonJS where it must (`runEslint` now reports
    which). The spike applies the same scoping to both, which held for these rules.

```bash
node native/tools/scope-evidence.js --out native/evidence/scope.json
```

**Added 2026-12-22 (milestone D3, first step):** ESLint's own tests for the three rules
(`tools/upstream-snippets.js`, shared with `tools/upstream-tests.js`), and with `--sweep` their
parenthesis and comment variants and the spike fixtures' (`tools/sweep-variants.js`, shared with
`tools/rule-tests.js`). Two defects found and fixed:
- ESLint's tests: a method's computed key (`class C { [a]() {} }`) was visited twice, so
  `no-use-before-define` reported it twice (14 snippets).
- The parenthesis sweep: `prefer-const` read an array pattern's names without removing
  parentheses, so `[a, (x)] = …` with an outer `x` was reported (4 variants; fixture `p15`).

The run fails when ESLint cannot parse a fixture: a duplicate name in `fixtures/` had silently
removed one file from the comparison.

## Results

| Rule (neostandard's options) | Fixtures | Spike fixtures | Real corpus | ESLint's tests | Parenthesis sweep | Comment sweep |
|---|---:|---:|---:|---:|---:|---:|
| `prefer-const` (`destructuring: all`) | 43 of 43 | 10 of 10 | 2,437 of 2,437 | 102 of 102 | 2,686 of 2,686 | 10,339 of 10,339 |
| `no-redeclare` (`builtinGlobals: false`) | 12 of 12 | 5 of 5 | 133 of 133 | 21 of 21 | 164 of 164 | 1,666 of 1,666 |
| `no-use-before-define` (functions, classes and variables `false`) | 1 of 1 | 10 of 10 | 40 of 40 | 129 of 129 | 1,762 of 1,762 | 8,785 of 8,785 |

All three agree exactly with ESLint, with no extra findings, on every corpus (2026-12-22). ESLint's
tests give 459 snippets ESLint parses under neostandard (68 more are TypeScript, JSX or sloppy-mode
code it cannot parse); the sweeps give 3,122 and 14,033 variants. Every rule runs on every file of
every corpus, not only on its own tests.
- **The comparison can fail.** Two deliberate breaks in `prefer-const` produced 60 and 600 extra
  findings on the real corpus:
  - accepting partly reassigned destructuring;
  - accepting a write from a nested scope.

  The shared fixtures caught neither break. The spike's own fixtures catch both (1 and 3
  extras).
- **`no-redeclare`** gets the case polint got wrong: `catch (e) { var e }`. The `var` belongs to
  the function scope, and ESLint does not check catch scopes.
- **`no-use-before-define`** needed one resolution rule beyond the obvious one, found by its only
  disagreement. A parameter default cannot see a variable declared only in the function body
  (`function f (a = b) { var b }`), so the reference resolves further out. This matches
  eslint-scope's `FunctionScope.__isValidResolution`, read in its source.
- **Speed:** parsing and all three rules took 4.2 to 4.7 s over the 5,110 files across runs, in
  one process. No ESLint timing for the same three rules was taken, so there is no comparison.

## What the rules needed

This is the deliverable ADR 0021 asked for: what our own analysis must provide. It lists what
ESLint's algorithms use, so it is an upper bound: a simpler rule might need less.

| Fact | `prefer-const` | `no-redeclare` | `no-use-before-define` |
|---|:-:|:-:|:-:|
| Scopes: module, function, block, `for`, `switch`, `catch` | ✔ | ✔ | ✔ |
| Scopes: named function expression, class, class field, static block | resolution only | excluded by kind | ✔ |
| Declarations with kind: `var`, `let`, `const`, function, class, parameter, catch, import | ✔ | ✔ | ✔ |
| `var` hoisted to the function scope; function declarations block-scoped | ✔ | ✔ | ✔ |
| References marked read, write, read-write and initializing | ✔ | | ✔ |
| References in source order, the target before the assigned value | ✔ | | |
| Static resolution to the innermost declaring scope, plus the parameter-default rule | ✔ | | ✔ |
| References that leave a scope unresolved there (`through`) | ✔ | | |
| Node shapes: destructuring patterns, statement position, `for` heads | ✔ | | ✔ |
| Positions: source ranges | | | ✔ |
| Immediately invoked functions, `static` members | | | ✔ |
| Types, control flow, a list of globals | | | |

None of the three needed types or control flow. A list of globals is not needed either, because
none of these rules reports undeclared names. So the core is one scope model, about 440 lines,
that the three rules share.

## Not covered

- **TypeScript syntax:** type-only declarations, enums and namespaces. TypeScript files are not
  in the corpus yet.
- **Other kinds of code:**
  - JSX identifiers;
  - `with` and `eval`, where ESLint resolves dynamically;
  - global-scope scripts and implicit globals;
  - `arguments`.

  None of these occurred in a way that changed a result.
- **Other rules:** `no-undef` needs neostandard's globals (tsc owns it, ADR 0022), and
  `no-unmodified-loop-condition` needs loop analysis. `no-unused-vars` was ported since
  (2026-12-22; below).
- **Control flow:** `no-unreachable`, `no-fallthrough`, `array-callback-return` and
  `constructor-super` are the next question, and a different kind of analysis.

## `no-unused-vars` on the same model (2026-12-22)

Ported from ESLint's rule with neostandard's options (`args: 'none'`, `caughtErrors: 'none'`,
`ignoreRestSiblings: true`, `vars: 'all'`) into `neostandard/scope/rules.js`, about 250 lines:
`isUsedVariable` with its reads for itself (`a += 1`, `a++`, `a = a + 1` unless inside a
function that may be stored), self-references inside the function a variable names, for-in and
for-of targets whose body starts with `return`, exported declarations, rest siblings, and the
report at the last write in the variable's own function scope. The model needed nothing new: it
already records reads, writes and initializations per reference. ESTree's lack of parentheses and
its flat sequences are mapped where the rule looks at parents.

Measured through the shipped owner (`tools/scope-evidence.js`, its `candidates`), on the first
run and after. ESLint's tests and both sweeps also agree exactly; they grow with every rule the
owner gains, so their counts are kept only in `evidence/scope.json`:

| Corpus | ESLint | Agree | Missed | Extra |
| --- | ---: | ---: | ---: | ---: |
| fixtures | 246 | 246 | 0 | 0 |
| own fixture (`fixtures/scope/unused-vars.js`) | 18 | 18 | 0 | 0 |
| real (5,110 files) | 121 | 121 | 0 | 0 |

Its own fixture also agrees at column and message. Against the filtered tsc route
([tsc experiment](../tsc/README.md#no-unused-vars-through-filtered-tsc)), which misses 36 of
ESLint's 252 test findings for the rule, this closes the self-update and self-call cases and
the catch-redeclare fixture pair. It is a candidate, off by default (ADR 0026, STATUS decision 4).

## no-unmodified-loop-condition

Ported onto the model (2026-12-22), a candidate as well. The rule walks every variable, the
configured globals included: ESLint reports `while (process) {}` and `while (undefined) {}`, not
`while (foo) {}`. The model has no global scope, so the owner makes those variables from the
module's unresolved references whose names are in `globals.d.ts`, the list of neostandard's
globals the TypeScript owner reads. Its patterns test ESTree node types, mapped here: TypeScript's
binary expression is ESTree's only when not logical, assignment or comma; `import(x)` is a call in
TypeScript but neither a sentinel nor dynamic in ESTree; a method's computed name is outside its
function. Exact on every corpus on the first run: real 35 of 35, fixtures 17, its own 17, ESLint's
tests 15, 3,946 parenthesis and 10,684 comment variants (`fixtures/scope/unmodified-loop.js`
covers the groups across variables, a write in a called function declaration and the globals).

Columns and messages: `columns.mjs` compares every rule of the owner, candidates, the flow rules
and the syntax rules (`scope/syntax.js`, STATUS decision 13) included, at line, column and message
against ESLint over the fixtures, the owner's own, the real corpus and the evidence's snippets:
81,945 files, 203,276 findings, 0 differences (100 files neither parses, 10 the owner leaves
unchecked: UPSTREAM.md U22), with neostandard's globals configured. Measuring the syntax rules
found two parse differences in the model, both fixed: a leading BOM was kept (line 1's columns
were one to the right), and a top-level `await` in a file with no import or export was read as a
name. JSX, which neostandard does not parse in `.js`, is refereed by ESLint 10 with JSX on in a
distribution-check row: a component's tag and an attribute's value are reads.

## no-import-assign

Ported onto the model (2026-12-22), a candidate. It is the first scope rule that reports somewhere
other than the identifier: at ESLint's write node, the nearest assignment, update, unary
expression, call, for-in or for-of. ESTree marks destructuring targets by type (ArrayPattern,
ObjectPattern, AssignmentPattern); TypeScript has only literals, so a literal is a target by where
it stands (an assignment's left, a for-in or for-of's left, or part of such a target), and a
default inside one is not an assignment. `Object.assign(ns)` and the like count when `Object` or
`Reflect` is not declared at module level, as ESLint looks it up from the module scope.

Measured: fixtures 2, its own fixture (`fixtures/scope/import-assign.mjs`, every form) 26, real 0,
ESLint's tests 59, parenthesis and comment variants, exact; the column pass agrees on where each is
reported. The first run missed 4 comment variants: `for (ns. // c⏎f in x)`, which TypeScript's parser
misreads (UPSTREAM.md U22). That misread also made owned rules report valid code, so both owners
now leave such a file unchecked (`neostandard/misread.js`), and the evidence counts it apart
(`excludedUnchecked`).

## no-obj-calls

Ported onto the model (2026-12-22), a candidate, with the part of eslint-utils' `ReferenceTracker`
the rule uses: from the configured globals (`Math`, `JSON`, `Reflect`, `Atomics`, `Intl`,
`Temporal`, `globalThis`, unless written anywhere) and the global objects (`global`, `globalThis`,
`window`; `self` is not configured under neostandard), through what passes a value on (logical
expressions, a conditional's branches, a sequence's last expression), into variables by
declaration, assignment, default or object destructuring, to a call or `new`. A call is reported
once for each way a global reaches it (`a = flag ? Math : JSON; a()` twice), so the rule reports
nodes and messages of its own rather than identifiers (`NODE_RULES` in `scope.js`). Exact on
every corpus: fixtures 4, its own (`fixtures/scope/obj-calls.js`) 23, real 0, ESLint's tests 76,
and their variants. Its own fixture first showed two differences, both fixed before measuring:
`'null'` where ESLint names a callee that has no name `'undefined'`, and one finding per call where
ESLint gives one per path.

## `arguments` and `global` comments

eslint-scope declares `arguments` in every function but an arrow function; the model does not, so
`while (arguments) break` was a miss of `no-unmodified-loop-condition` (found 2026-12-22, by a
probe, not by a corpus). `scope.js` now makes those variables from the references that reach the
module unresolved, for that rule only; the own fixture pins both the function and the arrow case.

`/* global name */` comments are read only with `--comment-globals` (STATUS decision 10;
`neostandard/comment-globals.js`, shared with the TypeScript owner). Then the comment's globals
join the configured ones, in a scope above the module's, as in eslint-scope: `no-unused-vars`
reports one nothing reads at its name in the comment, `no-redeclare` one declared again in a later
comment, and `no-obj-calls` and the loop rule follow them. Measured on its own row
(`tools/comment-globals-evidence.js`), with ESLint's inline config on, because every other row runs
ESLint with it off.

## What it means

- The scope part of what tsc cannot do is small, and exact agreement is reachable without
  ESLint's own scope analysis.
- Whether it becomes an engine, and in what form, is not decided. Options include a library
  beside the ast-grep ports, run by the distribution's command (ADR 0021 point 5).
- `prefer-const` alone accounts for 2,437 real findings, more than the other 15 scope and
  control-flow rules together (tsc experiment).
