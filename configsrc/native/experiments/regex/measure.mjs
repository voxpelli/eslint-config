// Experiment, not shipped: measures misleading.mjs, backreference.mjs, invalid.mjs and escape.mjs
// against ESLint's no-misleading-character-class, no-useless-backreference, no-invalid-regexp and
// no-useless-escape under neostandard, on every corpus of tools/owner-evidence.js, with their own
// fixtures.
//
//   node native/experiments/regex/measure.mjs [--out experiments/regex/result.json]

import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { NATIVE_DIR } from '../../tools/differential.js';
import { measureOwner } from '../../tools/owner-evidence.js';
import { checkBackreferences } from './backreference.mjs';
import { checkUselessEscapes } from './escape.mjs';
import { checkInvalidRegexp } from './invalid.mjs';
import { checkMisleading, REGEXPP_VERSION } from './misleading.mjs';

const { values } = parseArgs({ options: { out: { type: 'string' } } });
const started = performance.now();
const measured = await measureOwner({
  check: (files, unchecked) => [...checkMisleading(files, unchecked), ...checkBackreferences(files, []), ...checkInvalidRegexp(files, []), ...checkUselessEscapes(files, [])],
  fixtures: ['backreference.js', 'escape.js', 'invalid.js', 'misleading.js'].map(file => path.join(NATIVE_DIR, 'experiments/regex/fixtures', file)),
  name: 'regex-experiment',
  rules: ['no-invalid-regexp', 'no-misleading-character-class', 'no-useless-backreference', 'no-useless-escape'],
  typescriptParser: true,
});
if (values.out) await writeFile(path.resolve(NATIVE_DIR, values.out), `${JSON.stringify({ regexpp: REGEXPP_VERSION, rules: measured }, undefined, 2)}\n`);
for (const [rule, { corpora }] of Object.entries(measured)) {
  process.stdout.write(`${rule} (regexpp ${REGEXPP_VERSION})\n`);
  for (const { agree, corpus, eslint, extra, missed } of corpora) {
    process.stdout.write(`  ${corpus.name}: ${corpus.files} files, ESLint ${eslint}, agree ${agree}, missed ${missed.length}, extra ${extra.length}\n`);
    for (const line of [...missed.slice(0, 8).map(m => `missed ${m.at}`), ...extra.slice(0, 8).map(e => `extra ${e.at}`)]) process.stdout.write(`    ${line}\n`);
  }
}
process.stdout.write(`(${Math.round((performance.now() - started) / 1000)} s)\n`);
