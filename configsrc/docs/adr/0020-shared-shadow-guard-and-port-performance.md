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
