# Native distributions (experiment)

neostandard and `@voxpelli/eslint-config`, rebuilt on general engines (ast-grep, dprint and tsc).
When a distribution is built, each rule moves to one of those engines only when it is measured to report nothing ESLint would
not (except differences accepted as improvements), with every case it misses written down.
Everything else stays in ESLint. This is the destination half of the
[north star](../VISION.md#north-star). The track is D0–D5 in [ROADMAP.md](../ROADMAP.md). Nothing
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
| Stress budget | 12 large files per port, each under 2 s | `npm run stress` | no |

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

Experiments that informed decisions but ship nothing are in [`experiments/`](experiments): tsc,
the scope spike and polint.
