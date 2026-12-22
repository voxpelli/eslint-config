// Evidence for neostandard-native's scope owner (ADR 0024): neostandard/scope.js against ESLint's
// rules of the same names (its RULES) under neostandard, on every corpus of
// owner-evidence.js plus the owner's own fixtures (fixtures/scope/). The ledger lets the owner
// own a rule only when every corpus agrees exactly, and only for its OWNED rules: its CANDIDATES
// are measured in the same run and written apart (`candidates`), so the ledger does not see them.
//
//   node native/tools/scope-evidence.js [--out evidence/scope.json]

import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { CANDIDATES, checkScope, OWNED } from '../neostandard/scope.js';
import { NATIVE_DIR } from './differential.js';
import { digestFiles } from './digests.js';
import { installed } from './evidence.js';
import { measureOwner, scopeFixtures, scopeInputs } from './owner-evidence.js';

const { values } = parseArgs({ options: { out: { type: 'string' } } });
const started = performance.now();
const measured = await measureOwner({
  check: (files, unchecked) => checkScope(files, { rules: [...OWNED, ...CANDIDATES], unchecked }),
  typescriptParser: true,
  fixtures: await scopeFixtures(),
  name: 'scope-evidence',
  rules: [...OWNED, ...CANDIDATES],
});
const rules = Object.fromEntries(Object.entries(measured).filter(([rule]) => !CANDIDATES.has(rule)));
const candidates = Object.fromEntries(Object.entries(measured).filter(([rule]) => CANDIDATES.has(rule)));
const report = {
  candidates,
  inputs: await digestFiles(await scopeInputs()),
  rules,
  versions: { eslint: installed.eslint, neostandard: installed.neostandard, typescript: installed.typescript },
};
if (values.out) await writeFile(path.resolve(NATIVE_DIR, values.out), `${JSON.stringify(report, undefined, 2)}\n`);
for (const [rule, { corpora }] of Object.entries(measured)) {
  process.stdout.write(`${rule}${CANDIDATES.has(rule) ? ' (candidate, not owned)' : ''}\n`);
  for (const { agree, corpus, eslint, extra, missed } of corpora) {
    process.stdout.write(`  ${corpus.name}: ${corpus.files} files${corpus.excludedUnchecked ? ` (${corpus.excludedUnchecked} unchecked: misread, UPSTREAM.md U22)` : ''}, ESLint ${eslint}, agree ${agree}, missed ${missed.length}, extra ${extra.length}\n`);
    for (const { at } of [...missed.slice(0, 10).map(m => ({ at: `missed ${m.at}` })), ...extra.slice(0, 10).map(e => ({ at: `extra ${e.at}` }))]) process.stdout.write(`    ${at}\n`);
  }
}
process.stdout.write(`(${Math.round((performance.now() - started) / 1000)} s)\n`);
