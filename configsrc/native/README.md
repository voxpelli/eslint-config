# Native distributions (experiment)

neostandard and `@voxpelli/eslint-config`, converted to general engines (ast-grep, dprint and
tsc), plus, for six rules, a scope model of our own that is not a general engine but rules
ported from ESLint's source (ADR 0024): the maintainers' side of the [north star](../VISION.md#north-star). When a distribution is built,
each rule moves to one of those engines only when it is measured to report nothing ESLint would
not (except differences accepted as improvements), with every case it misses written down.
Everything else stays in ESLint. The track is D0–D5 in [ROADMAP.md](../ROADMAP.md). Nothing
here is published.

| Distribution | Extends | Who owns each rule, and why |
|---|---|---|
| [`neostandard/`](neostandard) | — | [LEDGER.md](LEDGER.md) |
| [`voxpelli-nostyle/`](voxpelli-nostyle) | neostandard-native | [voxpelli-nostyle/LEDGER.md](voxpelli-nostyle/LEDGER.md) |
| [`voxpelli/`](voxpelli) | voxpelli-nostyle-native | [voxpelli/LEDGER.md](voxpelli/LEDGER.md) |

Each distribution has a `.config-src` that delivers its engines' configs: `eslint.config.js` for
the rules still in ESLint, `sgconfig.yml`, `dprint.json` and `tsconfig.json`. The ledgers are
generated. Do not edit them by hand.

## How a port earns its place

Every port is checked against these, and each check uses ESLint as the referee:

| Check | What it reads | Command | Runs in `npm run check` |
|---|---|---|---|
| Differential | fixtures and 5,110 real files | `npm run differential` (writes `evidence/`) | its digests, yes |
| Rule tests | `<distribution>/rule-tests/`, written next to the ports; known differences in `rule-divergences.yml` | `node tools/rule-tests.js` | yes |
| Parenthesis sweep | every rule-test case with each expression wrapped in parentheses; ratchet `paren-gaps.yml` | `node tools/rule-tests.js --parens` | yes |
| ESLint's own rule tests | the tests of the core rules at the installed ESLint's tag, fetched once into `.work/` and parsed, never run; ratchet `upstream-gaps.yml` | `npm run upstream-tests` (`--write` to update, `--show <rule>` to list) | no: it needs the network once |
| Comment sweep | every rule-test case with a block or a line comment between two tokens; per-port counts in `comment-gaps.yml` | `node tools/rule-tests.js --comments` | yes |
| Stress budget | 12 large files per port, and 20 for each owner that is not a port, each under 2 s, with recorded exceptions (two ports, two `tsc.js` shapes, and `deep-nesting.js`, which both owners leave unchecked) | `npm run stress` | no |

The two owners that are not ast-grep ports, `neostandard/tsc.js` (a filtered TypeScript
checker, [ADR 0022](../docs/adr/0022-tsc-owns-no-undef.md), [ADR 0025](../docs/adr/0025-tsc-owner-this-before-super.md))
and `neostandard/scope.js` (our scope model, [ADR 0024](../docs/adr/0024-scope-owner.md)), are measured by `tools/owner-evidence.js` on
the fixtures, the real corpus, ESLint's own tests for their rules and those tests' parenthesis
and comment variants: `node tools/tsc-owner-evidence.js --out evidence/tsc-owner.json` and
`node tools/scope-evidence.js --out evidence/scope.json`. Both, and `tools/tsc-coverage.js` (the
layers' tsc evidence, which faces the same corpora), need the network once per ESLint tag, so `npm run generate` does too when it reports their evidence as stale.
Each owner also carries candidates, built and measured in the same run but off by default and
written apart in the evidence ([ADR 0026](../docs/adr/0026-owner-candidates-off-by-default.md));
`experiments/scope/columns.mjs` compares the scope owner's findings at line, column and message.

Over-reports are fixed or sent back to ESLint. Misses may stay, written next to the port
([ADR 0020](../docs/adr/0020-shared-shadow-guard-and-port-performance.md)). The current counts are
in [STATUS.md](../STATUS.md) and the ledgers.

## Work on it

```bash
npm ci                    # in the repository root, then in configsrc/, then here
npm run generate          # shadow guards, ledgers, layer configs
npm run check             # generated files current, every engine runs, rule tests and sweep agree
npm run upstream-tests    # ESLint's own tests against the ports
```

After a port changes, re-measure the evidence with `npm run differential`, plus the two layer
runs listed in [STATUS.md](../STATUS.md). Then run `generate` and `check`, and let them finish
before committing.

Experiments that informed decisions are in [`experiments/`](experiments): tsc, the scope spike
(now `neostandard/scope.js`) and polint.
