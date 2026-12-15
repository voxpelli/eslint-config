# `configsrc check --json`: contract `configsrc-check/1`

`configsrc check` is the read-only CI check (ADR 0007). With `--json` it prints one JSON document
on stdout. This page is the contract for that document. The machine-readable version is
[`schema/check-result-1.json`](../schema/check-result-1.json) (JSON Schema 2020-12), and every
case below is validated against it in `test/filesystem/check-json.test.js`.

It is part of the reference ponyfill, not of the ConfigSrc format (SPEC §8). Decision record:
[ADR 0017](adr/0017-check-json-contract.md).

## Exit code, stdout and `status`

| Exit | stdout | `status` | Meaning |
|---|---|---|---|
| 0 | result | `ok` | Converged: nothing to create, update or retire, no conflicts |
| 1 | result | `drift` | At least one finding; `sync` would change something, or a conflict needs a person |
| 2 | result | `error` | A finding has code `UNSUPPORTED_COMPOSITION`: no `sync` can materialize this plan |
| 2 | error envelope | `error` | A ConfigSrc error stopped the check (a broken manifest, a denied read, an invalid state file) |
| 2 | **empty** | — | A usage error (an unknown flag, a missing argument) or an unexpected failure; the message is on stderr |

`status` and the exit code always agree, so a consumer can read either one.

## Result

```json
{
  "contract": "configsrc-check/1",
  "status": "drift",
  "findings": [
    { "action": "conflict", "code": "DIRTY_OUTPUT", "output": "eslint.config.mjs", "reason": "owned output was edited since it was generated" }
  ],
  "notMaterialized": [
    { "filename": ".prettierrc", "reason": "no-adapter" }
  ]
}
```

| Field | Type | Stable | Meaning |
|---|---|---|---|
| `contract` | `"configsrc-check/1"` | yes | The contract version. Check it before reading anything else. |
| `status` | `ok` \| `drift` \| `error` | yes | See the table above. |
| `findings[]` | array | yes | Ordered by `output`, then `code`, in UTF-8 byte order. Empty exactly when `status` is `ok`. |
| `findings[].action` | `create`, `update`, `refresh`, `forget`, `retire-pending`, `conflict`, `recover` | yes | What `sync` would do. `conflict` means it will not. `recover` means an interrupted sync must be completed first. |
| `findings[].code` | an error code from SPEC §7 | yes | `STALE_PLAN` for anything `sync` would do; the conflict's own code otherwise (`DIRTY_OUTPUT`, `UNMANAGED_OUTPUT`, `CONFIG_CONFLICT`, `UNSUPPORTED_COMPOSITION`, an adapter's error); `RECOVERY_REQUIRED` for `recover`. |
| `findings[].output` | path | yes | The output file, relative to the project root and `/`-separated. |
| `findings[].reason` | string | **no** | A human-readable explanation. Its wording may change in any release. |
| `notMaterialized[]` | array | yes | Mapped filenames the ponyfill does not write: `no-adapter` (no adapter claims the filename) or `family-not-selected` (excluded by `--family`). These are not findings. |

## Error envelope

```json
{
  "contract": "configsrc-check/1",
  "status": "error",
  "error": {
    "code": "PARSE_ERROR",
    "message": "Unknown field \"nope\"",
    "path": "base/.config-src",
    "chain": [".config-src", "base/.config-src"],
    "remediation": "…"
  }
}
```

`code` and `message` are always present. `path`, `chain` (manifests, outermost first) and
`remediation` are present when they apply. Paths are relative to the project root. A path in an
allowed read root outside the project starts with `../`. `message` and `remediation` are human
text and are not stable.

## Compatibility

- Adding an optional field, a new `action`, a new `notMaterialized` reason or a new error code is
  allowed within `configsrc-check/1`. A consumer should treat an unknown `action` or `code` as a
  finding it cannot classify, not as success.
- Removing or retyping a field, changing the meaning of `status` or of an exit code, or changing
  the order of `findings` changes the contract to `configsrc-check/2`.
- The schema is closed (`additionalProperties: false`), so it describes exactly this version. A
  consumer that validates against it must update the schema along with configsrc.

## Example: GitHub Actions annotations

```bash
configsrc check --json > check.json || true
jq -r '.findings[]? | "::error file=\(.output)::\(.code): \(.reason)"' check.json
jq -r '.error? // empty | "::error file=\(.path // ".config-src")::\(.code): \(.message)"' check.json
```

The ponyfill has no built-in annotation format; the JSON is the interface.
