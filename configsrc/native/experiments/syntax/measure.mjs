// Experiment, not shipped: measures syntax.mjs against ESLint's no-dupe-keys,
// no-dupe-class-members, no-loss-of-precision, no-unexpected-multiline, no-irregular-whitespace
// and unicode-bom under neostandard, on every corpus of tools/owner-evidence.js, with its own
// fixtures (now the scope owner's, fixtures/scope/).
//
//   node native/experiments/syntax/measure.mjs [--out experiments/syntax/result.json]

import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { NATIVE_DIR } from '../../tools/differential.js';
import { measureOwner } from '../../tools/owner-evidence.js';
import { checkSyntax, RULES } from './syntax.mjs';

const { values } = parseArgs({ options: { out: { type: 'string' } } });
const started = performance.now();
const measured = await measureOwner({
  check: (files, unchecked) => checkSyntax(files, unchecked),
  fixtures: ['bom-only.js', 'syntax.js', 'whitespace.js'].map(file => path.join(NATIVE_DIR, 'fixtures/scope', file)),
  name: 'syntax-experiment',
  rules: [...RULES],
  typescriptParser: true,
});
if (values.out) await writeFile(path.resolve(NATIVE_DIR, values.out), `${JSON.stringify({ rules: measured }, undefined, 2)}\n`);
for (const [rule, { corpora }] of Object.entries(measured)) {
  process.stdout.write(`${rule}\n`);
  for (const { agree, corpus, eslint, extra, missed } of corpora) {
    process.stdout.write(`  ${corpus.name}: ${corpus.files} files, ESLint ${eslint}, agree ${agree}, missed ${missed.length}, extra ${extra.length}\n`);
    for (const line of [...missed.slice(0, 8).map(m => `missed ${m.at}`), ...extra.slice(0, 8).map(e => `extra ${e.at}`)]) process.stdout.write(`    ${line}\n`);
  }
}
process.stdout.write(`(${Math.round((performance.now() - started) / 1000)} s)\n`);
