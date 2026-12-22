// Evidence for neostandard-native's TypeScript owner, neostandard/tsc.js: no-undef (ADR 0022) and
// no-this-before-super (ADR 0025), against ESLint's rules under neostandard, on every corpus of
// owner-evidence.js (fixtures, its own fixtures in fixtures/tsc/, real code, ESLint's own tests for
// both rules and their parenthesis and comment variants; the network on first run). Also writes
// neostandard/globals.d.ts, which the checker reads.
//
// Every no-undef difference is listed with a label from labelOf(): the class of difference, whose
// verdict (match ESLint, policy, improvement, engine defect) is recorded in VERDICTS and LEDGER.md.
// TypeScript's suppression comments are neutralized, as ESLint runs with inline config off.
// Its CANDIDATES are measured in the same run and written apart (`candidates`), so the ledger does
// not see them.
//
//   node native/tools/tsc-owner-evidence.js [--out evidence/tsc-owner.json]

import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';

import ts from 'typescript';

import { CANDIDATES, checkTsc, OWNED } from '../neostandard/tsc.js';
import { digestFiles } from './digests.js';
import { installed } from './evidence.js';
import { globalsDeclaration } from './no-undef-globals.js';
import { NATIVE_DIR, REPO_ROOT } from './differential.js';
import { measureOwner, tscFixtures, tscOwnerInputs } from './owner-evidence.js';

const GLOBALS = path.join(NATIVE_DIR, 'neostandard/globals.d.ts');

/** The verdict for each class of difference (see native/experiments/tsc/README.md, intent verdicts). */
export const VERDICTS = {
  'self assigned as an expando': 'engine defect: in a JavaScript file, tsc takes `self.x = …` as declaring `self`',
  'unclassified': 'not yet classified',
};

const neutralize = (/** @type {string} */ text) => text.replaceAll(/@ts-(?=ignore|nocheck|expect-error|check)/g, '@xx-');

/**
 * @param {string} key file:line, relative to the repository root
 * @param {'missed'|'extra'} side
 * @returns {Promise<string>}
 */
async function labelOf (key, side) {
  const separator = key.lastIndexOf(':');
  const text = await readFile(path.join(REPO_ROOT, key.slice(0, separator)), 'utf8');
  const line = text.split('\n')[Number(key.slice(separator + 1)) - 1] ?? '';
  return side === 'missed' && /\bself\b/.test(line) && /\bself\.\w+\s*=[^=]/.test(text) ? 'self assigned as an expando' : 'unclassified';
}

const { values } = parseArgs({ options: { out: { type: 'string' } } });
await writeFile(GLOBALS, await globalsDeclaration());
const measured = await measureOwner({
  typescriptParser: true,
  check: (files, unchecked) => checkTsc(files, { rules: [...OWNED, ...CANDIDATES], unchecked, readFile: file => ts.sys.readFile(file) === undefined ? undefined : neutralize(/** @type {string} */ (ts.sys.readFile(file))) })
    .map(({ file, line, rule }) => ({ file, line, rule })),
  fixtures: await tscFixtures(),
  labelOf: (key, side, rule) => (rule === 'no-undef' ? labelOf(key, side) : Promise.resolve('unclassified')),
  name: 'tsc-owner-evidence',
  rules: [...OWNED, ...CANDIDATES],
});
const rules = Object.fromEntries(Object.entries(measured).filter(([rule]) => !CANDIDATES.has(rule)));
const candidates = Object.fromEntries(Object.entries(measured).filter(([rule]) => CANDIDATES.has(rule)));
/** @type {Record<string, number>} */
const labels = {};
for (const { corpora: ruleCorpora } of Object.values(measured)) {
  for (const { extra, missed } of ruleCorpora) {
    for (const { label } of [...missed, ...extra]) labels[label] = (labels[label] ?? 0) + 1;
  }
}
const report = {
  candidates,
  inputs: await digestFiles(await tscOwnerInputs()),
  labels,
  rules,
  verdicts: VERDICTS,
  versions: { eslint: installed.eslint, neostandard: installed.neostandard, typescript: installed.typescript },
};
if (values.out) await writeFile(path.resolve(NATIVE_DIR, values.out), `${JSON.stringify(report, undefined, 2)}\n`);
for (const [rule, { corpora: ruleCorpora }] of Object.entries(measured)) {
  process.stdout.write(`${rule}${CANDIDATES.has(rule) ? ' (candidate, not owned)' : ''}\n`);
  for (const { agree, corpus, eslint, extra, missed } of ruleCorpora) {
    process.stdout.write(`  ${corpus.name}: ${corpus.files} files${corpus.excludedUnchecked ? ` (${corpus.excludedUnchecked} unchecked: misread, UPSTREAM.md U22)` : ''}, ESLint ${eslint}, agree ${agree}, missed ${missed.length}, extra ${extra.length}\n`);
    for (const { at } of [...missed.slice(0, 5).map(m => ({ at: `missed ${m.at}` })), ...extra.slice(0, 5).map(e => ({ at: `extra ${e.at}` }))]) process.stdout.write(`    ${at}\n`);
  }
}
process.stdout.write(`labels ${JSON.stringify(labels)}\n`);
