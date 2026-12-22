// Compares polint's findings (full.json, from `polint check --format json`) with ESLint's,
// per rule, as multisets of (file, line), the grain of tools/differential.js.
//
//   node compare.mjs <scratch dir holding full.json and proj/corpus-map.json>

import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { fixtureCorpus, realCorpus, runEslint } from '../../tools/differential.js';

const IDS = ['no-const-assign', 'no-class-assign', 'no-func-assign', 'no-import-assign', 'no-redeclare', 'no-global-assign'];

/**
 * @param {Map<string, number>} counts
 * @returns {number}
 */
const total = counts => counts.values().reduce((sum, count) => sum + count, 0);

const scratch = process.argv[2] ?? '.';
/** @type {Array<{ from: string, to: string }>} */
const map = JSON.parse(await readFile(path.join(scratch, 'proj/corpus-map.json'), 'utf8'));
const back = new Map(map.map(entry => [`src/${entry.to}`, entry.from]));
/** @type {{ diagnostics: Array<{ rule_id: string, file: string, range: { start_line: number } }> }} */
const report = JSON.parse(await readFile(path.join(scratch, 'full.json'), 'utf8'));
const files = [...(await fixtureCorpus()), ...(await realCorpus())];
const eslint = await runEslint(files, IDS);
const unparsable = (eslint.unparsable ?? []).map(String);

for (const id of IDS) {
  const expected = eslint.findings.get(id) ?? new Map();
  /** @type {Map<string, number>} */
  const actual = new Map();
  const diagnostics = report.diagnostics.filter(diagnostic => diagnostic.rule_id === `eslint/${id}`);
  for (const diagnostic of diagnostics) {
    const from = back.get(diagnostic.file);
    if (!from || unparsable.some(file => file.endsWith(from))) continue;
    const key = `${from}:${diagnostic.range.start_line}`;
    actual.set(key, (actual.get(key) ?? 0) + 1);
  }
  const keys = new Set([...expected.keys(), ...actual.keys()]);
  const differing = [...keys].filter(key => (expected.get(key) ?? 0) !== (actual.get(key) ?? 0));
  process.stdout.write(`${id}: eslint ${total(expected)}, polint ${total(actual)}, differing lines ${differing.length}\n`);
  for (const key of differing) {
    process.stdout.write(`  ${key}: eslint ${expected.get(key) ?? 0}, polint ${actual.get(key) ?? 0}\n`);
  }
}
