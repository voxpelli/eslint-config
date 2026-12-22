# ADR 0022: A filtered TypeScript checker owns `no-undef` in neostandard-native; differences get an intent verdict

**Status:** Accepted (experiment) · **Date:** 2026-12-16

## Context

ADR 0010 §5 kept tsc from owning any rule in neostandard-native: plain `tsc --checkJs` gives
every user all of its other type errors, which is a policy change, not a port. ADR 0021 point 2
measured tsc and left the question open.

The challenge of that measurement ([experiment](../../native/experiments/tsc/README.md#challenge))
found that most of tsc's `no-undef` gap came from the harness, not from tsc: diagnostic codes
missing from the mapping, the `lib.dom` and `@types/node` declarations, names in JSDoc types,
and `typeof` operands. The maintainer then decided that tsc should own `no-undef`.

## Decision

1. **The owner is a filtered checker, not plain tsc.** `native/neostandard/no-undef.js` (renamed
   `tsc.js` by ADR 0025, which adds `no-this-before-super` to the same program) runs
   the TypeScript checker and reports only what ESLint's `no-undef` means under neostandard:
   - only "cannot find name" diagnostics and their variants, at an identifier: 19 codes,
     including TS2693 for a type used as a value and TS18004 for a shorthand property, but not
     TS2503 and TS2833 ("cannot find namespace"), which plain JavaScript cannot produce. The
     distribution check fails if the installed TypeScript has a name diagnostic the list lacks;
   - against exactly ESLint's globals: `neostandard/globals.d.ts`, generated from ESLint's
     builtins for neostandard's `ecmaVersion` plus neostandard's `globals`, with no TypeScript
     lib and no `@types` loaded;
   - each file as its own module, as ESLint lints files one at a time. tsc does not fully allow
     this: in JavaScript it takes `globalThis.x = …`, a top-level `this.x = …` and
     `Object.defineProperty(globalThis, 'x', …)` as declaring a global for every file in the
     program, so names "declared" only by such expandos are reported (found by an adversarial
     review, 2026-12-16); the generator fails if
     neostandard's globals differ between `.js`, `.cjs` and `.mjs` files, since the checker
     declares one set for all of them;
   - not in JSDoc comments, and not the operand of `typeof`, also through parentheses (neostandard sets `typeof: false`);
   - plus names whose only "declaration" is a JavaScript expando assignment (`self.x = …`),
     which tsc accepts and which declare nothing at runtime.

2. **It still has to be exact.** `tools/no-undef-evidence.js` (now `tsc-owner-evidence.js`, writing
   `evidence/tsc-owner.json`) runs the shipped checker against ESLint on the differential's corpora: 389 of 389 findings on the
   fixtures (38 files, `fixtures/edge-no-undef.js` among them) and 587 of 587 on the real corpus, with no misses and no extras. Both tools run with inline comments ignored: ESLint with
   `allowInlineConfig: false`, so `/* global */` is invisible, and the checker with `@ts-` comments
   neutralized. `tools/ledger.js`
   moves the rule only for a maintainer decision listed in its `DECIDED` table and only while
   the evidence is exact and fresh.

3. **The layers do not inherit it.** voxpelli-nostyle enables `no-undef` itself and keeps it in
   ESLint (ADR 0018). Its type-checking tsc runs unfiltered, as before.

4. **Differences get an intent verdict.** Where an engine and ESLint differ and the difference is
   hard to replicate, ask what the rule is for before choosing. Each class of difference gets one
   verdict: *match ESLint* (filter or fix the engine), *policy* (a deliberate choice; the
   maintainer decides), *improvement* (the engine catches what the rule exists to catch and
   ESLint misses it, or skips a report the rule's purpose does not call for), *engine defect*, or *moot* (code the distribution already forbids). An
   improvement is listed for the maintainer, never adopted silently. The first table is in the
   tsc experiment's README.

   *2026-12-16:* the maintainer accepted the first three improvements: `no-use-before-define`
   reading a later `const` inside an async IIFE, `no-fallthrough` not reporting an empty `case`
   clause after a blank line, and `no-unused-vars` reporting unused private members and unused
   JSDoc imports. An engine that takes one of these rules over may differ from ESLint in exactly
   that class; its evidence must count the class apart. No rule changed owner.

   *2026-12-16:* `.cjs` files follow Node.js, which runs them as CommonJS scripts, not
   neostandard's ESLint, which parses every file as a module (UPSTREAM.md U15). So
   `no-lone-blocks--script` keeps reporting a block whose only declaration is a function in a
   `.cjs` file; `native/neostandard/rule-divergences.yml` records it as an accepted improvement.

## Consequences

- neostandard-native: 89 ast-grep, 1 tsc, 32 dprint, 32 ESLint, of 154. It needs `typescript`
  installed. The distribution check runs the checker in a project and asserts what it reports.
- Running it is a separate command (`node node_modules/…/neostandard/no-undef.js <files>`, now `tsc.js`) until
  the per-distribution command (ADR 0021 point 5) exists. The evidence run takes about 27 s on 5,110 files, ESLint's run included; the checker alone was not timed.
- Consumer migrations, documented and not built:
  - globals a project adds (`languageOptions.globals`, `/* global */` comments) do not reach
    the checker; since 2026-12-22, `--comment-globals` reads the comments as ESLint does, off
    by default and measured exact (STATUS decision 10);
  - `// eslint-disable` comments for `no-undef` stop working; `// @ts-ignore`,
    `// @ts-expect-error` and `// @ts-nocheck` are the disables, and they silence every
    diagnostic on the line or file, not only this rule's. Confirmed by the maintainer on
    2026-12-22, after a change that ignored them was reverted; the distribution check pins it.
- The evidence covers `.js`, `.cjs` and `.mjs`, the measured kinds. TypeScript files are not
  measured.
- Supersedes ADR 0010 §5 for `no-undef` only.
