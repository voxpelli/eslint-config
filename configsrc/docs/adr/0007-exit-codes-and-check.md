# ADR 0007: Exit codes, `check` semantics and unmaterialized filenames

**Status:** Accepted (prototype) · **Date:** 2026-12-15

## Decision

- Exit codes: **0** converged/success. **1** drift or ownership conflict; nothing destructive was
  done. **2** error: invalid manifest, I/O failure, `RECOVERY_REQUIRED`, or
  `UNSUPPORTED_COMPOSITION`. Unsupported composition is an error (2), not drift (1), because no
  `sync` can fix it.
- `check` is CI-oriented and read-only. It reports:
  - `DIRTY_OUTPUT` for an edited owned output
  - `UNMANAGED_OUTPUT` for a user file where an output would go
  - `STALE_PLAN` for any pending create, update, refresh or retirement, including input changes
    detected by `inputs` digests
- Filenames the manifest maps but no built-in adapter owns (e.g. `dprint.json` today) are reported
  as **warnings** and never materialized. Writing them would mean inventing an adapter.
- A plain `sync` never deletes. Removing outputs that are no longer required is opt-in (`--prune`),
  and only for unchanged owned files. Otherwise they stay `retire-pending`.
- `--adopt` takes ownership only of files that are byte-identical to the output that would be
  generated.

## Consequences

The provisional codes in the handover map onto these exit codes. They are not a stable CLI contract;
review them before any release.
