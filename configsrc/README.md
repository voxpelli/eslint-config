# ConfigSrc (experimental prototype)

**Where we are heading** ([VISION.md](VISION.md), accepted by the maintainer): a project names its code policy in
one line. Small general engines (ast-grep, dprint, tsc) enforce that policy. When the policy is built, its
maintainers move each rule to one of them, and only with evidence: it reports nothing ESLint would not, except differences
accepted as improvements, and every case it misses is written down. ESLint becomes the maintainers' referee, not every project's runtime.

This repository holds two halves:

- **The format: configuration by reference.** One `.config-src` file tells any tool, in any
  language, where its configuration lives. The tool stays in charge of what that configuration
  means. Resolvers in JavaScript, Go and Rust agree on every fixture. Adapters exist today for
  ESLint, dprint, ast-grep and tsconfig. A Rust, Go or Python tool (rustfmt, golangci-lint, Ruff)
  could use the same file through the SDKs, but no adapter for one exists yet. This is the *means*,
  and its scope is not limited to JavaScript.
- **The native distributions ([`native/`](native)).** neostandard and `@voxpelli/eslint-config`
  are rebuilt on those engines, rule by rule, with a ledger of who owns what and why. This is the
  *destination*, and its scope is JavaScript (TypeScript next). See
  [VISION.md](VISION.md#two-scopes-the-spec-and-the-distributions-on-top-of-it) for how the two
  scopes differ.

| | State |
|---|---|
| Format, resolver (JS, Go, Rust), ESLint ponyfill, LSP smoke | ✅ verified (C0, C1) |
| neostandard-native | 🧪 122 of 154 rules leave ESLint. On ESLint's own tests, the ports of 15 rules over-report on 46 snippets, which ADR 0020 does not allow; fixing them is milestone D1 |
| voxpelli-native | 🧪 124 of 615 rules leave ESLint; no plan yet for the 325 unicorn rules |
| Autofix, editor integration for the ports, a distribution command, TypeScript files | ⬜ not built |
| Native `.config-src` support in any tool | ⛔ none; nothing is published or proposed upstream |

> ⚠️ **Unreleased research prototype** of RFC-C Alternative 2, Revision 3. Not published, not
> endorsed by any tool, and the format is not frozen. See [STATUS.md](STATUS.md) for what is verified.

```toml
# .config-src
version = 1
root = true
extends = "./policy-deps/eslint-config/.config-src"
```

```bash
configsrc plan    # what would change (read-only)
configsrc sync    # write eslint.config.mjs, a one-line re-export the unmodified ESLint finds
configsrc check   # CI: exit 1 on drift, edits or stale outputs
```

## What is here

| Path | Contents |
|---|---|
| [`src/core/`](src/core) | Read-only resolver: parse, expand, discover. No writes, no execution, no network. |
| [`src/ponyfill/`](src/ponyfill) | `configsrc` CLI: ESLint adapter, ownership state, lock, journal and crash recovery |
| [`sdk/go/`](sdk/go), [`sdk/rust/`](sdk/rust) | Independent read-only cores for Go and Rust tools and language servers |
| [`conformance/`](conformance) | 58 language-neutral fixtures, run by all three cores |
| [`test/`](test) | Filesystem safety, crash recovery, real ESLint parity, real vscode-eslint LSP |
| [`examples/eslint-config-ponyfill/`](examples/eslint-config-ponyfill) | `npm run demo`: an end-to-end run against this repository's real config |
| [`native/`](native) | The native distributions, their ports, ledgers, evidence and the tools that check them against ESLint ([native/README.md](native/README.md)) |
| [`site/`](site) | Landing page (static) and `spec.html`, generated from `SPEC.md` by `npm run build:site`; a unit test fails if it drifts |

## Documents

- [SPEC.md](SPEC.md): draft format and resolution rules (C0 subset)
- [STATUS.md](STATUS.md): verified capabilities, versions, findings and limitations
- [ROADMAP.md](ROADMAP.md): milestones C0–C7 (the format) and D0–D5 (the distributions), with their gates
- [VISION.md](VISION.md): the north star, how we measure progress towards it, and what could make it wrong
- [DESIGN.md](DESIGN.md): design document (context, goals, design, alternatives, cross-cutting concerns)
- [BRAND.md](BRAND.md): name, voice, visual identity
- [docs/adr/](docs/adr): architecture decision records
- [docs/sdk.md](docs/sdk.md): SDK contract and tool/LSP integration guide
- [UPSTREAM.md](UPSTREAM.md): log of upstream bugs found while dogfooding (none reported)
- [docs/proposals/](docs/proposals): changes to other packages (not applied)

## CLI

```
configsrc resolve                 Resolved plan with provenance (read-only)
configsrc explain <filename>      Discovery, trace and materialization status (read-only)
configsrc plan                    Preview creates/updates/retirements/conflicts (read-only)
configsrc sync                    Materialize native config files safely
configsrc check                   Verify outputs, ownership and inputs (read-only)
configsrc clean <output...>|--all Remove unchanged, owned outputs only

--root <dir>  --allow-read <dir>  --family <name>  --from <dir>
--adopt  --prune  --dry-run  --json  --help  --version
```

Each command takes only its own flags; `configsrc <command> --help` lists them. Built on
[peowly](https://github.com/voxpelli/peowly) and
[peowly-commands](https://github.com/voxpelli/peowly-commands) ([ADR 0015](docs/adr/0015-cli-on-peowly.md)).
Requires Node `^22.22.2 || ^24.15.0 || >=26.0.0`.

Exit codes: `0` converged · `1` drift or ownership conflict (nothing destructive done) · `2` error
or unsupported composition. `configsrc check --json` is a versioned contract for CI
(`configsrc-check/1`): [docs/check-json.md](docs/check-json.md), with a JSON Schema in
[schema/](schema/check-result-1.json).

Files the ponyfill manages in a project:

| File | Purpose | Commit it? |
|---|---|---|
| `eslint.config.mjs` | Generated stub | Yes (committed-stub mode), or ignore it and run `sync` in setup |
| `.config-src.state.json` | Ownership record: which outputs configsrc wrote, and their hashes | Yes, with the stub |
| `.config-src.lock/` | Transient lock | No |
| `.config-src.txn/` | Transient transaction journal; present only after a crash | No |

## Safety model in one paragraph

The resolver reads only manifests and checks that artifacts exist inside canonical read roots; it
never reads or executes artifact contents. `sync` writes only files it can prove it owns: recorded
in state with matching bytes, or created exclusively. It never follows a symlinked destination,
never deletes without `--prune`, and never steals a lock. A crash is rolled forward on the next run,
and any unexpected third value stops with `RECOVERY_REQUIRED`. See ADRs 0005–0007.

## Develop

```bash
npm ci            # in the repository root first: the tests use its ESLint and config
cd configsrc && npm ci
npm test          # lint, tsc, unit, integration, LSP
```

Requires Node ^22.13 or ≥24. The Go SDK declares `go 1.24.7`; the Rust SDK uses edition 2024 (tested with Rust 1.97; minimum supported version not determined).
