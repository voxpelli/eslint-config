# ADR 0004: Deterministic ordering, explicit BOM handling and TOML version evidence

**Status:** Accepted (prototype); TOML version is an **open question** · **Date:** 2026-12-15

## Context

The plan must be byte-for-byte reproducible across implementations, because SDKs in other languages
and tools hash and compare it. Three sources of nondeterminism came up during implementation:

1. **Map order.** TOML tables are unordered. JavaScript objects enumerate integer-like keys (`"9"`,
   `"10"`) before others, Go maps are randomised, and Rust's `BTreeMap` sorts by bytes.
2. **Byte-order mark.** smol-toml, go-toml and toml-rs disagreed on whether a leading U+FEFF is
   allowed.
3. **TOML version.** RFC-C says TOML 1.0. All three pinned parsers (smol-toml 1.9.1, go-toml v2.4.3,
   toml 0.9.12) also accept TOML 1.1 syntax.

## Decision

- Wherever a map is iterated (`sources`, plans, state), the order is **Unicode code point order of
  the key**, which equals UTF-8 byte order. This is implemented with `Buffer.compare` in JS,
  `sort.Strings` in Go and `BTreeMap` in Rust. Fixture `resolution/source-key-order` pins it.
- A single leading BOM is stripped **explicitly** before parsing, in all three cores. Invalid UTF-8
  is a `PARSE_ERROR` (fatal decoding).
- `version` must be the integer `1`. smol-toml runs with `integersAsBigInt` so that `1.0` is
  rejected rather than coerced.
- **TOML 1.1 acceptance is recorded, not fixed.** The corpus has no fixture that requires either
  rejecting or accepting TOML 1.1 syntax. Pinning parsers that reject it would cost more than it is
  worth at C0.

## Open question

Should version 1 *require* rejection of TOML 1.1-only syntax (multi-line inline tables, `\e`,
optional seconds)? Requiring it means a hand-written grammar check in every core, or parser options
none of the three offers today. Recommendation: specify "TOML 1.0; TOML 1.1-only syntax is
unspecified in version 1", and decide in C6 with other implementers.
