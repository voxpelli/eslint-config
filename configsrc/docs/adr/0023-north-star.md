# ADR 0023: One north star: one line of policy, enforced by proven general engines, with ESLint as the referee

**Status:** Decision 1 accepted by the maintainer ("Accept north star", 2026-12-17); decisions 2–5 and the consequences are the coordinator's proposal · **Date:** 2026-12-17

## Context

The handover asked for ConfigSrc, a format that tells native tools where their configuration
lives. Since then, most of the work has gone into the native distributions: neostandard and
`@voxpelli/eslint-config` rebuilt on ast-grep, dprint and tsc, with ESLint as the referee
(ADRs 0010–0022). [VISION.md](../../VISION.md) still described only the format. As a result, the
repository had two stated goals and no way to decide between them when they compete for time.

Three findings shape the choice:

- **The distributions needed almost nothing from the format beyond `extends`.** That holds for
  three layered distributions (ADRs 0016 and 0018), so the composition grammar (C2) has no
  measured need.
- **The distributions do need the format.** Each engine brings its own stub file, and the format
  brings those stubs back to one line per project.
- **The evidence method was not yet independent enough.** It found over-reports on 46 snippets, in
  15 rules, on ESLint's own rule tests, after the ports' own rule tests and the parenthesis sweep had both
  passed (ADR 0020 note).

## Decision

1. **North star:**

   > A project names its code policy in one line. Small general engines enforce that policy. When
   > the policy is built, its maintainers move each rule to one of them, and only with evidence: it
   > reports nothing the reference linter would not, except differences accepted as improvements, and
   > every case it misses is written down. The reference linter becomes the maintainers' referee, not
   > every project's runtime.

   The first wording required that a port report "what the reference linter reports, and nothing
   the reference does not". That ruled out two things the maintainer had already decided: the
   accepted improvement (`no-lone-blocks--script`, Node.js semantics for `.cjs`) and "close enough,
   documented". The advisor's challenge found this, and the maintainer had it reworded on
   2026-12-17. The maintainer then noted that "each rule moves" read as if it happened in the
   project, so the sentence now says rules move when the policy is built, by its maintainers
   (ADR 0010 note).

2. **The format is the means, the distributions the destination.** Format work is justified by
   what a distribution or a consumer measurably needs. C2 grammar stays unstarted until a
   distribution cannot be built without it.

   **Note (2026-12-17):** the maintainer gave the spec its own goal and measure (VISION.md, the projects' side),
   so this decision now covers grammar only. Adapters and reach into other ecosystems (Ruff,
   rustfmt, golangci-lint) are justified by the spec's own measure, not by what a JavaScript
   distribution needs. New grammar, such as C2's `layers`, `sets` and `defaults`, still waits for a
   policy that cannot be built without it.

3. **North-star metric:** per distribution, the rules a consumer's ESLint still enforces, which
   should reach 0. The generated ledgers count it.

4. **Guardrails, which must hold for the metric to count:**
   - zero over-reports on every corpus we have;
   - every miss written down next to its port;
   - one line for the project;
   - no regression for users in speed, editor feedback, autofix or file kinds.

   The first is ADR 0020's rule. The second restates the maintainer's "close enough, documented"
   (ADR 0021), and the third the ownership model (ADR 0005). The fourth is the coordinator's addition and stays a proposal within this ADR: the maintainer
   accepted the north star sentence, not each guardrail's wording. It
   gates recommending a distribution to consumers (D4), not moving a rule within the experiment,
   and it comes from the post-ESLint gap analysis rather than from a maintainer answer.

5. **An independent oracle for every port.** Each port is checked against at least one corpus its
   authors did not write: ESLint's tests for core rules (`native/tools/upstream-tests.js`), and the
   plugins' own tests once read.

## Consequences

- The next distributions work is the over-report round: the ports of the 15 rules are fixed, or those rules go
  back to ESLint. ADR 0020 already decides this, so it needs no new approval.
- [ROADMAP.md](../../ROADMAP.md) gains a distributions track (D0–D5) beside C0–C7, with the same
  rule that a milestone is done when its gate has evidence.
- The proposals in VISION.md (a conformance corpus for lint rules, policy with evidence attached)
  stay proposals. Nothing is filed or published for them.
- Format work now needs a distribution or a consumer that measurably needs it. C2 stays unstarted
  until then.
- The north star does not narrow the spec: `.config-src` stays language- and tool-neutral, with
  resolvers in JavaScript, Go and Rust (ADR 0009). "The format is the means" describes its role in
  this repository, not its scope.

**Note (2026-12-17, split by scope):** the maintainer pointed out that "move" fits only a policy
converted from an existing linter, not one written new for ConfigSrc. At the maintainer's prompt,
the accepted words were split into three levels by where they apply, with the words unchanged
(VISION.md, "North star"):

1. "A project names its code policy in one line" is the spec's level. It holds for every policy, in
   any language.
2. "Small general engines enforce that policy" holds for policies built on general engines, the
   direction of the policies here. It is not required by the spec: the C1 demo's policy uses ESLint
   alone.
3. The evidence clause and the referee sentence hold for a policy converted from an existing
   linter, as neostandard and `@voxpelli/eslint-config` are.

For a policy written new, what evidence it owes is left open; none exists here.

The maintainer then merged levels 2 and 3 (2026-12-17): general engines are the direction of
converting a policy here, and the spec requires neither. Two levels remain: the spec's one line,
and converting an existing policy to general engines, which holds the rest of the words.

**Note (2026-12-17, two sides):** at the maintainer's suggestion, the two levels became two sides
of the same project, one for each audience, with no ranking between them: the projects that use a
policy (the spec, with its own goal and measure) and the maintainers who build one (converting a
policy to general engines). "Level" had read as a hierarchy, and as if one side were a later stage
of the other. The words are unchanged.

**Note (2026-12-17, pitches):** at the maintainer's request, each side opens with a short pitch:
"One file names a project's code policy. Every tool finds its config there." and "Each rule moves
to a small engine only with evidence. The old linter becomes the referee." The pitches summarize;
the accepted wording in decision 1 stays the precise statement, and VISION.md keeps it in full.
The projects' pitch says "one file", not "one line", at the maintainer's choice: a `.config-src`
is several lines, so the accepted "one line" reads as figurative.
