# Experiment: scope rules on polint

**Status:** 🧪 measured once, 2026-12-16. Not wired into any distribution, and no ledger change:
ADR 0010 asks for exact agreement on every corpus, and two of the six rules do not have it.

[polint](https://github.com/oaiz-io/polint) 0.6.2 is a Rust framework for repository-local lint
rules. Its JavaScript facts come from Oxc's semantic analysis: symbols, their definitions, and
references with a read, write or call kind, resolved or not. This pack rebuilds six scope-based
ESLint core rules on those facts and compares them with ESLint, per (file, line), on the
differential's fixtures and real corpus.

## Result

| Rule | ESLint | polint | Result | What differs |
|---|---|---|---|---|
| `no-const-assign` | 20 | 20 | exact | — |
| `no-class-assign` | 1 | 1 | exact | — |
| `no-func-assign` | 48 | 48 | exact | — |
| `no-global-assign` | 32 | 32 | exact | Same read-only list as the ast-grep port; scope comes from Oxc, not from a copied guard |
| `no-import-assign` | 2 | 1 | approximate | `ns.join = 1`: a write to a member of a namespace import is a plain `Read` of `ns` in the facts |
| `no-redeclare` | 145 | 147 | approximate | `catch (e) { var e }` is allowed (Annex B). The facts do not tell a catch parameter from a function parameter, and skipping all parameters loses 7 findings ESLint reports (3 of them in the real corpus) |

Each rule is a few lines of Rust over `Symbols` and `References` (`rules/src/scope_rules.rs`).
`probe/facts` in the same pack prints every symbol and reference; the comparison runs only
`eslint/*`.

Other observations, all measured here:

- **Source type and parse errors:** `.js` is parsed as a module and `.cjs` as a script (Oxc picks
  it from the extension), consistent with the agreement above. ESLint cannot parse 85 corpus files
  and polint reported parse errors in 2; the 85 are left out of the comparison, as in the
  differential, so polint silently analysing files ESLint rejects is not measured here.
- **A rule pack inside `node_modules` works:** `[rules] paths = ["node_modules/fake-preset/rules"]`
  ran. polint compiles the pack with cargo in the consumer's checkout.
- **Costs:** the CLI was built from source with `cargo install polint --locked`, the first install
  line in polint's README: 3 min 36 s for a 36 MB binary. That was the heaviest route, not a
  requirement. It also compiled the Go frontend this corpus never uses (`--no-default-features
  --features lang-typescript` leaves it out), and polint publishes checksummed prebuilt CLIs for
  Linux and macOS on x86_64 and aarch64 (`scripts/install.sh`, and an `oaiz-io/polint` GitHub
  Action that falls back to cargo only when an asset is missing); there is no Windows build or npm
  package (read, not measured). The rule pack is the part no install route avoids: every pack,
  even a configuration-driven one such as upstream's `examples/config-denied-literal`, is a Rust
  crate compiled with cargo. Ours already uses the thin `sdk` feature, so it does not rebuild the
  engine or parsers; it builds in about 25 s once polint's SDK is compiled. A check over the 5,211 files in scope took about 2 min per
  run, with or without its cache (the first run also rebuilt the pack), and left a 1.6 GB
  `.polint/cache` for this corpus. Of the 5,232 copied files, 21 fell outside polint's default
  workspace (it excludes `vendor/` and `target/`). `polint init` writes a `rust-toolchain.toml`
  pinning Rust 1.95; it was removed here before building, so whether rustup would fetch that
  toolchain was not observed.

## What it means for this setup

- **It removes a workaround.** The copied shadow guard (ADR 0020, `tools/shadow-guard.js`)
  approximates what polint's facts give exactly. A port that needs only "is this name the global?"
  plus a name or a write would be simpler on polint; `no-global-assign`, the guard's source, was
  exact here. But polint exposes no syntax tree,
  so a port that also needs shape (`new Array(1, 2)` has two arguments, `Boolean(x)` is in a test
  position) cannot move to it alone.
- **It does not fit a shared preset.** A prebuilt CLI removes the 3.5-minute build, but every
  consumer would still need Rust 1.95 or newer and a cargo build of the pack, and a cache that reached 1.6 GB for this 5,211-file corpus. Upstream lists prebuilt packs only as a research plan.
- **Its own scope is different.** polint says it is not an ESLint replacement and ships no rules;
  it is for policy only one repository knows. That role it could fill next to any linter.

## Reproduce

```bash
cargo install polint --locked --root <scratch>/bin   # what was run; the prebuilt CLI is lighter
```

Then, in a scratch directory: `git init`, copy `polint.toml` to `.polint.toml` and `rules/` to
`.polint/rules/`, copy the corpus with `node copy-corpus.mjs <scratch>/proj/src`, run
`polint check --format json --fail-on none --only-rule 'eslint/*' --max-diagnostics 1000000 > <scratch>/full.json`,
and compare with `node compare.mjs <scratch>`.
