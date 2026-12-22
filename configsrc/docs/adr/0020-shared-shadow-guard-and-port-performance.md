# ADR 0020: One shadow guard copied by a generator; port performance held by a stress budget

**Status:** Accepted (experiment) · **Date:** 2026-12-15

## Context

Edge-case fixtures (`native/fixtures/edge-*.js`) showed that five ports shipped as exact under
ADR 0010 had gaps. Two of them, and four candidates that could then become exact, need the same
check: is a global name (`undefined`, `Boolean`, `Function`, `Object` and so on) shadowed by a local
binding at this point? That check is about 100 lines of ast-grep YAML.

There are two ways to share it in ast-grep 0.51.4:

- A utility in `utilDirs`. These do not see the calling rule's metavariables (tested, and by
  design upstream), so one utility cannot ask about "the name matched here".
- A parameterized utility (`arguments:`, since 0.42). It works on 0.51.4 (tested), but upstream
  marks it experimental and it turns off kind-based pruning. UPSTREAM.md U12.

Separately, a stress run found six shipped ports taking 13 to 27 s on one file with thousands of
siblings. ast-grep checks constraints only after a rule matches, and `inside` with `field` and
`nthChild` cost time per sibling (read in ast-grep's source; UPSTREAM.md U10).

## Decision

1. **The guard is written once**, in `no-global-assign`'s `utils.shadowed`. `native/tools/
   shadow-guard.js` copies it into a local utility of every port that marks a block with
   `# shadow-guard: begin NAME` / `# shadow-guard: end`, binding the name by `regex`.
   `npm run check:generated` fails if a copy is stale.
2. **Port authoring order:** cheap `kind` and name `regex` checks come first; a kind-only
   `inside` precedes an `inside` with `field`; `nthChild` comes last in an `all`.
3. **`npm run stress`** in `native/` scans each port alone over generated files of thousands of
   siblings with a 2 s budget per port and file. Exceptions are named in the tool with a reason
   and their own budget: `no-duplicate-case` (each case against every earlier case) and
   `camelcase` (each `var` against every earlier declaration in its scope), both quadratic
   where ESLint uses a hash lookup. It is not part of `npm test`: it takes about
   90 s and CI does not install `native/`.
4. **"Exact" (ADR 0010) means exact on the measured corpus.** A gap a port's note documents but no
   fixture exercises is not measured. Each newly found gap adds a fixture.

## Consequences

- Generated copies duplicate bytes in the shipped rules; the generator check keeps them equal.
  Switch to parameterized utilities once upstream calls them stable and pruning is measured.
- The performance rules are enforced by the stress budget only when someone runs it, locally.
- Other ports document unmeasured gaps; auditing them is a scope decision for the maintainer.

## Note (2026-12-16, confirmed 2026-12-17): rule tests pin known gaps instead of fixtures

Point 4 says each newly found gap adds a fixture. Since the rule tests (ROADMAP, STATUS) and the
parenthesis sweep, gaps found outside the corpora are recorded in
`native/neostandard/rule-divergences.yml` instead, with both tools' counts and a verdict, and
the referee fails when a count changes. A fixture would make the port "approximate" and send the
rule back to ESLint (ADR 0021); the registry keeps the port shipped while its note states the
gap, which follows the maintainer's standing answer "close enough, documented" (with "full
parity eventually"). Entries the parser cannot express are marked "engine defect" (UPSTREAM.md
U16). On 2026-12-16 the registry held 39 entries: 16 open, 22 engine defects, 1 accepted. The
maintainer confirmed this on 2026-12-17 ("keep gaps recorded") over the alternative of demoting
every port with an open entry. Point 4 now reads: a newly found gap adds a fixture when it occurs
in real code, and a registry entry, with the gap stated in the port's note, otherwise. This
applies to misses only: a port that reports what ESLint does not (an over-report) is fixed or
sent back to ESLint, since a user cannot satisfy a false report. The one open over-report and two
more misses were fixed on 2026-12-17, leaving 35 entries: 12 open misses, 22 engine defects and
1 accepted.

**Note (2026-12-17, later):** "no over-reports" held only for the rule tests written next to the
ports. ESLint v10.16.0's own tests for the 71 core rules (`native/tools/upstream-tests.js`,
ratchet `neostandard/upstream-gaps.yml`) found over-reports on 46 snippets, in 15 rules, and
misses on 185 (a snippet that is both counts in both). By the rule above, the ports of each of
the 15 are fixed or sent back to ESLint; until then they ship
against this ADR, and the ledger says so. The same run found two regressions from the parenthesis
round (fixed) and a third miss, which brings the registry to 36 entries, 13 of them open misses. The point-4 wording above (fixture for real code, entry otherwise) is the
coordinator's reading of the decision; the maintainer may change it.

**Note (2026-12-22):** the gate is met: 13 of the 15 were fixed and none went back to ESLint; the
other 2 were reclassified (below), which is not a fix. Seven lacked a condition
ESLint has (use-isnan: at most two arguments to indexOf; no-implied-eval: no global
`execScript`; object-shorthand: `__proto__`; no-useless-constructor: simple parameters for
`super(...arguments)`; no-self-assign: a computed key must be a reference or a literal;
no-useless-computed-key: BigInt; no-constant-condition: a line continuation in a template).
Four lacked the shadow guard (prefer-promise-reject-errors, symbol-description, no-throw-literal,
accessor-pairs); prefer-promise-reject-errors also skips a call where a nested function, catch
clause or loop binds the reject name anywhere inside it (a miss when in doubt). accessor-pairs also stopped comparing computed and
numeric keys, which ESLint normalises (`[1e2]` is `100`): such a setter is reported only when its
group has no getter, which adds 13 misses. Five were one report on another line: ast-grep reports a
node from its first line, ESLint the callee name, the right side or the operator. new-cap,
no-new-native-nonconstructor and no-self-assign now match the node ESLint reports. eqeqeq cannot:
ast-grep 0.51.4 cannot match an anonymous operator token. no-unneeded-ternary's snippet is misparsed
by tree-sitter (UPSTREAM.md U17). The oracle now counts a snippet with one report on each side, on
different lines, as `line`, not as an over-report and a miss: two do. Whether those two may stay is
the maintainer's call. Result: 0 over-reports, 192 misses (was 185), 2 `line`. Every fixed snippet
is in its port's rule tests.

**Note (2026-12-22, milestone D2):** the rule tests of eslint-plugin-n, eslint-plugin-promise and
ESLint Stylistic now feed the same oracle (Stylistic's on dprint-formatted snippets, since its ports
check dprint output): no over-reports, after one fix. A comment sweep (`rule-tests.js --comments`,
a block or a line comment between two tokens of every rule-test case) is a second gate in
`npm run check`: on the ports as they were it found 79 over-reports in 8 ports, all fixed. It
counts a variant whose reports match ESLint's but for one moved to another line as `line`, not
as an over-report; this is wider than the oracle's `line` (one report on each side), as a comment
between a node's start and the token ESLint reports at moves only ESLint's report. 139 such
variants and 184 misses are counted per port in `comment-gaps.yml`. 17 variants still
over-report: after `let`, `static`, `get`, `set` or `await` and a line break, tree-sitter ends the
statement or member (UPSTREAM.md U18), so no port can match ESLint; they are recorded as
`engine defect` in the divergence registry rather than sent back to ESLint, since they need a line
comment at that spot. Whether the `line` class (now 2 + 139) and these 17 may stay is the
maintainer's call.
