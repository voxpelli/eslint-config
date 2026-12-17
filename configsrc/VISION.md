# ConfigSrc vision

## North star

> **A project names its code policy in one line. Small general engines enforce that policy. When
> the policy is built, its maintainers move each rule to one of them, and only with evidence: it
> reports nothing the reference linter would not, except differences accepted as improvements, and
> every case it misses is written down. The reference linter becomes the maintainers' referee, not
> every project's runtime.**

The coordinator proposed this sentence and the maintainer accepted it on 2026-12-17, then had it
reworded the same day: first so that it allows accepted improvements and documented misses, as the
guardrails already did, then so that it says rules move when the policy is built, not in the
project ([ADR 0023](docs/adr/0023-north-star.md)). It was put together from decisions the maintainer has already made: no all-in-one linter replaces ESLint;
tsc first, then a scope analysis of our own; "close enough, documented"; "full parity eventually"; a
command per distribution; JavaScript and TypeScript first ([ADR 0021](docs/adr/0021-post-eslint-direction.md)).
Everything below follows from it, and each part says whether it is
**verified**, a **decision** or a **proposal**.

The two halves of this repository serve the one goal:

- **ConfigSrc**, the format, is the *means*. The "one line" is a `.config-src` file that points at a
  distribution. Today a project needs a stub per tool for this (`eslint.config.js`,
  `tsconfig.json`, `dprint.json`, `sgconfig.yml`). Moving rules to several engines multiplies those
  stubs, and ConfigSrc takes them back to one line.
- **The native distributions** (`native/`) are the *destination*. neostandard and
  `@voxpelli/eslint-config` are being rebuilt on ast-grep, dprint and tsc, with ESLint as the
  referee. They are also the evidence of what the format actually needs.

## Two scopes: the spec and the distributions on top of it

The two halves are different things with different reach. They should not be confused.

| | ConfigSrc, the spec | neostandard-native and voxpelli-native |
|---|---|---|
| **What it is** | A file format ([SPEC.md](SPEC.md)) and resolution rules: `.config-src` tells any tool where the config file it looks for lives | Two code-policy distributions, each a set of config files for several engines plus the evidence for every rule |
| **Languages and tools** | Any language and any tool that reads a config file by name: `eslint.config.js`, `tsconfig.json`, `dprint.json`, but equally `ruff.toml`, `rustfmt.toml`, `clippy.toml` or `.golangci.yml`. It knows nothing about what a config file means | JavaScript only for now, TypeScript next (decision, ADR 0021). They are about lint and format rules, and nothing else |
| **Who implements it** | Any tool, in its own language: resolvers in JavaScript, Go and Rust pass the same 58 fixtures, so a Rust or Go tool or language server needs no Node.js ([docs/sdk.md](docs/sdk.md)) | This repository, as the first consumer of the spec |
| **Its own reference** | The conformance fixtures: every implementation must agree on all of them | ESLint, and the neostandard and `@voxpelli/eslint-config` configs they rebuild |
| **Verified today** | ✅ The three resolvers and the fixtures. ✅ Adapters that write the files for ESLint, dprint, ast-grep and tsconfig (C1, C3). ⬜ No adapter for a Rust, Go or Python tool: `ruff.toml` and others are resolved in fixtures, but nothing writes or runs them yet | 🧪 Experiments in `native/`, with ledgers. Nothing published |
| **Would stay true if the other failed** | Yes. Without the distributions, `.config-src` still points tools at shared config in any ecosystem | Partly. Without the format, a distribution needs a config stub per engine in each project |

The north star above is the distributions' goal, and it says "reference linter" because that is
their method. The spec has a wider but plainer goal: shared configuration, for any tool in any
language, found from one declaration. The JavaScript distributions are its first and most
demanding user, not its boundary. A Rust distribution (rustfmt and clippy) or a Go one
(golangci-lint) would use the spec the same way, with its own reference and its own evidence. None
exists here, and none is planned (📝).

## How we know we are getting closer

**North-star metric.** For each distribution, the number of rules a consumer's ESLint still
enforces, which should reach 0. The generated ledgers count it. Figures quoted elsewhere in this
file were measured on 2026-12-17, and they go stale. The ledgers and [STATUS.md](STATUS.md) are
current.

- [neostandard-native](native/LEDGER.md)
- [voxpelli-nostyle-native](native/voxpelli-nostyle/LEDGER.md)
- [voxpelli-native](native/voxpelli/LEDGER.md)

**What the count hides.** A consumer gains only when the count reaches 0. Until then they run
ESLint *and* the native engines, which is more tooling than before, not less. A rule count also
weighs a rule nobody breaks the same as one that fires thousands of times: 30 of neostandard's 89
ports never fire on the real corpus. So the metric has a companion (📝 proposal): the share of
ESLint's findings on the real corpus that the native engines produce.
- For neostandard-native (measured 2026-12-17 on the 5,110 real files ESLint parses) that share is 43%. Two formatting
  rules that stay in ESLint because they conflict with dprint, `@stylistic/indent` and
  `@stylistic/no-tabs`, make up 474,052 of the 834,381 findings. Without them the share is 98.7%.
- What stands between neostandard and zero is therefore mostly a formatter question, not a porting
  one, and the roadmap should treat it first.

**Guardrails.** The metric only counts while all of these hold:

1. **Zero over-reports.** Over-reports are counted on every corpus we have: fixtures, real code,
   each port's rule tests, the parenthesis sweep and ESLint's own rule tests. A user cannot satisfy
   a false report, so an over-reporting port is fixed or goes back to ESLint (decision,
   [ADR 0020](docs/adr/0020-shared-shadow-guard-and-port-performance.md)).
   - **Not met today:** on ESLint's own tests, the ports of 15 rules over-report on 46 snippets
     ([STATUS](STATUS.md)).
2. **Every miss is written down.** A port may miss what ESLint catches only if the miss is listed
   next to the port: "close enough, documented" (decision). Misses then shrink towards "full parity
   eventually" (decision).
3. **The project gets one line.** Its owner adds no per-tool stubs to maintain, and editing what
   ConfigSrc wrote is detected, never overwritten ([ADR 0005](docs/adr/0005-eslint-adapter-stub.md)).
4. **Nothing gets worse for a consumer who switches.** This is a 📝 proposed gate on recommending
   a distribution to consumers (milestone D4), not on moving a rule inside the experiment. Before
   anyone is asked to drop ESLint, the distribution must match it in speed, editor feedback,
   autofix and file kinds. The concern comes from the [gap analysis](docs/proposals/post-eslint/README.md),
   not from a maintainer decision.
   - **Already in place:** rules leave ESLint only in the file kinds that were measured
     ([ADR 0016](docs/adr/0016-measured-file-kinds.md)).
   - **Not met:** no port has autofix or editor feedback, and there is no runner yet. The 122
     moved rules are fine as an experiment and not yet fine for consumers.

## Principles

1. **Native engines stay in charge.** ConfigSrc never parses, merges or runs ESLint, dprint, ast-grep
   or TypeScript configuration. It returns a path and an inspectable plan. *Verified* by the
   boundaries test.
2. **Evidence moves rules, not intent.** A rule changes engine when it is measured to agree, in the
   file kinds that were measured, and the evidence is kept and re-checked
   ([ADR 0010](docs/adr/0010-evidence-based-rule-ownership.md)). Each claim of "exact" names the
   corpus it holds on.
3. **Independent oracles beat self-written tests.** Tests written next to a port share its blind
   spots.
   - The parenthesis sweep found 920 disagreements, after every rule test had passed.
   - ESLint's own tests then found over-reports on 46 snippets, after the sweep was clean.
   - Every new corpus has found something. The next one will too.
4. **General engines, composed.** No all-in-one linter replaces ESLint, since that changes the engine
   but not the shape (decision, ADR 0021). Each engine does one thing: ast-grep matches structure,
   dprint formats, tsc checks types. The scope analysis is our own, and still a spike.
5. **Explicit beats clever. Fail closed, stay inspectable.** References are local relative paths,
   with no package lookups, downloads or conditionals. A broken declaration is an error with a
   chain and a remediation, and `explain` shows every replaced contribution.
6. **Small enough to implement twice.** The format must stay small enough that independent
   implementations agree on every fixture. Three do: JavaScript, Go and Rust
   ([ADR 0009](docs/adr/0009-three-independent-cores.md)).
7. **Nothing leaves this repository without approval.** No packages are published and no upstream
   issues or pull requests are filed. Upstream bugs go in [UPSTREAM.md](UPSTREAM.md).

## Where we are honest about it (adversarial)

These are facts we have measured. Each one could make the north star wrong, or much further away
than it looks.

- **"Exact" has been wrong before.** Ports reported as exact on fixtures and 5,110 real files
  differed from ESLint on about 5% of ESLint's own test snippets. Those tests cover only the core
  rules, not `n/`, `promise/` or `@stylistic/`.
  - Most snippets are edge cases real code rarely contains, but some are not.
  - The bar is now "exact on every corpus we have". Each new corpus has lowered the count.
- **The format needed less than it proposed.** Three layered distributions were built with
  `extends` alone. The `layers`, `sets` and `defaults` grammar (C2) has no evidence of need yet
  ([ROADMAP](ROADMAP.md)). The format's case rests on removing stubs, not on composition grammar.
- **voxpelli is far away.**
  - 491 of its 615 rules are still in ESLint, 325 of them from eslint-plugin-unicorn.
  - Porting those by hand is not a plan
    ([gap analysis](docs/proposals/post-eslint/README.md)), and no plan exists yet.
- **The platform is missing.** There is no autofix, no editor integration for the ports, no single
  runner or reporter, and nothing for `.jsx` or TypeScript files. ESLint gives users all of these
  today.
- **Speed is unproven.** 0.11 s for the ports against 3.3 s for ESLint is not a like-for-like
  comparison. The tsc-owned `no-undef` costs 33 s and up to 2.7 GB on the corpus.
- **Nobody uses it.** There are no consumers, no published packages and no upstream partner. The
  rule tests and the upstream check run only locally, because CI is out of budget.
- **The roadmap assembles a linter.** Our own scope model, 89 hand-written rules, a runner, a
  reporter and autofix (D3, D4) are the parts ADR 0021 calls an all-in-one linter. What differs is
  only how they are held together. Each rule is a file one engine runs. Ownership is per rule and
  measured. Any rule can go back to ESLint, or to a better engine, without a migration. If that
  difference ever stops being true, this direction has become the thing it rejected.
- **The destination may not need the format.** A command per distribution can find its own
  engines' configs, and then a project needs no `.config-src` at all. The format earns its place
  only where something runs an engine without that command: an editor extension, a language
  server, a pre-commit hook, a project's own scripts. Those read the native config files, and
  ConfigSrc is what keeps them in one line and in step. If no such reader matters, the format is
  the ponyfill for the transition, and that is still an acceptable outcome (📝 open question).
- **Two costs are not yet counted.**
  - *Overrides.* A project that changes one rule must know which engine owns it. An ESLint
    override does not reach a port, and every engine has its own suppression comment. "One line"
    holds only for a project that overrides nothing.
  - *Upgrades.* Every ESLint, plugin or neostandard release makes the evidence stale (lockfile
    digests) and needs every port re-measured. Today that is a person running the checks by hand.
- **ESLint stays forever, for maintainers.** The method measures against ESLint, so it cannot stop
  depending on ESLint. That is by design, but it means "past ESLint" is for consumers, not for
  maintainers.

## When to step back (📝 proposal)

"Zero over-reports on every corpus we have" can never be finished, since every new corpus has
found something. Without a rule for that, the work has no end and no way to fail. Proposed:

- **A new corpus is a round, not an alarm.** The over-reports a new corpus finds are fixed, or
  their ports sent back to ESLint, before the round closes. Until then the ports keep shipping and
  the ledger says so, as D1 does now.
- **Real code is the exception.** An over-report found in real code sends its port back to ESLint
  at once, because users meet it. All 46 open over-reports are in ESLint's test snippets; none is
  in the 5,110 real files.
- **The direction is wrong if any of these comes true:**
  - a like-for-like measurement shows the native stack is not faster for a typical project;
  - milestone D5 ends without a measured method for unicorn's 325 rules;
  - the formatter question above has no answer that keeps neostandard's style.

## What success looks like (aspirational)

- **Near term.**
  - neostandard-native has zero over-reports on every corpus.
  - Every miss is listed next to its port.
  - The ESLint rules a consumer runs fall from 32 to the ones that need a semantic engine not yet
    built.
  - A team replaces its per-tool stubs with one `.config-src` and a CI `configsrc check`.
- **Medium term.**
  - A command per distribution gives users one run, one report and autofix where the engine
    offers it.
  - The scope spike owns `prefer-const`, `no-redeclare`, `no-use-before-define` and
    `no-unused-vars`.
  - neostandard runs on TypeScript files too.
  - A Go or Rust tool resolves the same `.config-src` through its SDK.
- **Long term, only if earned.**
  - A consumer of neostandard-native runs no ESLint at all.
  - voxpelli-native follows, by whatever method the unicorn rules turn out to need.
  - Tools whose maintainers find it useful read `.config-src` in their own discovery, and the
    ponyfill retires itself one tool family at a time.
  - If native adoption never happens, generated stubs with drift checks are still a valid outcome.

## Openings within reach (opportunistic)

These are 📝 proposals, each small and each building on something that already exists:

- **More independent corpora.** eslint-plugin-n, eslint-plugin-promise and ESLint Stylistic each
  ship rule tests in ESLint's format, and `upstream-tests.js` could read them the same way. That
  would cover the 18 plugin rules among the 89 that neostandard-native ports, which have no
  independent oracle today.
- **More sweeps.** Variant sweeps beyond parentheses:
  - a comment inserted between every pair of tokens, since two of the regressions were comments;
  - shadowing every global a port names, since that was the over-report class.
- **Shadow guards from the scope spike.** The generated shadow guard is a text-level approximation
  of scope ([ADR 0020](docs/adr/0020-shared-shadow-guard-and-port-performance.md)). The spike's
  scope model could answer "is this name the global?" exactly.
- **The ledger as a product.** The ledger records which engine owns each rule, with what evidence
  and which known gaps. It is already generated; offered to consumers, it would let them see what
  changes before they switch.

## Further out (visionary, all 📝 proposals)

- **A conformance corpus for lint rules.** ECMAScript has test262, which any engine can run.
  Lint rules have nothing like it.
  - ESLint's own rule tests, with ESLint's verdict on each snippet recorded, would work as one for
    any engine: ast-grep, a Rust linter, a language server.
  - A recorded disagreement becomes a shared, reviewable fact rather than a private bug.
- **Policy with evidence attached.** A distribution ships its rules together with the evidence
  that each engine enforces them, so a consumer can read why each rule is owned where it is. Where
  the check happens is decided: when the distribution is built, by its maintainers, not when a
  project uses it (maintainer, 2026-12-17). A project never needs ESLint to referee, and
  `configsrc check` stays a check of outputs and ownership.
- **Engines as replaceable parts.** Once the ownership, the corpora and the referee all live in the
  distribution, a better engine for a rule is a measured swap, not a migration.

## Not the goal

- A linter *product*: one bundle of parser, scope analysis, rule catalogue and runner that must
  be adopted whole. The parts the roadmap builds stay separate and replaceable per rule (see
  above). Also not the goal: a universal rule format.
- Package resolution, downloads, executable providers, conditionals, globs or merging native
  configuration in the format (RFC-C §01).
- Contacting upstream maintainers, publishing or filing anything elsewhere without the maintainer's
  approval.
