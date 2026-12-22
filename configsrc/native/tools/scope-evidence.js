// Evidence for neostandard-native's scope owner (ADR 0024): neostandard/scope.js against ESLint's
// prefer-const, no-redeclare and no-use-before-define under neostandard, on every corpus of
// owner-evidence.js plus the owner's own fixtures (fixtures/scope/). The ledger lets the owner
// own a rule only when every corpus agrees exactly.
//
//   node native/tools/scope-evidence.js [--out evidence/scope.json]

import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { checkScope, RULES } from '../neostandard/scope.js';
import { NATIVE_DIR } from './differential.js';
import { digestFiles } from './digests.js';
import { installed } from './evidence.js';
import { measureOwner, scopeFixtures, scopeInputs } from './owner-evidence.js';

const { values } = parseArgs({ options: { out: { type: 'string' } } });
const started = performance.now();
const rules = await measureOwner({
  check: files => checkScope(files),
  fixtures: await scopeFixtures(),
  name: 'scope-evidence',
  rules: Object.keys(RULES),
});
const report = {
  inputs: await digestFiles(await scopeInputs()),
  rules,
  versions: { eslint: installed.eslint, neostandard: installed.neostandard, typescript: installed.typescript },
};
if (values.out) await writeFile(path.resolve(NATIVE_DIR, values.out), `${JSON.stringify(report, undefined, 2)}\n`);
for (const [rule, { corpora }] of Object.entries(rules)) {
  process.stdout.write(`${rule}\n`);
  for (const { agree, corpus, eslint, extra, missed } of corpora) {
    process.stdout.write(`  ${corpus.name}: ${corpus.files} files, ESLint ${eslint}, agree ${agree}, missed ${missed.length}, extra ${extra.length}\n`);
    for (const { at } of [...missed.slice(0, 10).map(m => ({ at: `missed ${m.at}` })), ...extra.slice(0, 10).map(e => ({ at: `extra ${e.at}` }))]) process.stdout.write(`    ${at}\n`);
  }
}
process.stdout.write(`(${Math.round((performance.now() - started) / 1000)} s)\n`);
