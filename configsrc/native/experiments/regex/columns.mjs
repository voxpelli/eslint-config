// Experiment, not shipped: the four regex rules against ESLint at line, column and message, on the
// real corpus, every snippet the evidence run wrote (.work/regex-experiment, from measure.mjs) and
// the experiment's own fixtures. Files ESLint cannot parse, or TypeScript misreads (UPSTREAM.md
// U22), are left out and counted.
//
//   node native/experiments/regex/measure.mjs && node native/experiments/regex/columns.mjs

import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { Linter } from 'eslint';
import neostandard from 'neostandard';

import { NATIVE_DIR, realCorpus } from '../../tools/differential.js';
import { checkBackreferences } from './backreference.mjs';
import { checkUselessEscapes } from './escape.mjs';
import { checkInvalidRegexp } from './invalid.mjs';
import { checkMisleading } from './misleading.mjs';

const RULES = new Set(['no-invalid-regexp', 'no-misleading-character-class', 'no-useless-backreference', 'no-useless-escape']);
const linter = new Linter();
const config = [...neostandard({ noStyle: true })];
const files = [...(await realCorpus())];
const SNIPPETS = path.join(NATIVE_DIR, '.work/regex-experiment');
// eslint-disable-next-line n/no-sync -- a measurement, before any file is read
for (const file of readdirSync(SNIPPETS, { recursive: true })) if (String(file).endsWith('.js')) files.push(path.join(SNIPPETS, String(file)));
for (const name of ['backreference', 'escape', 'invalid', 'misleading']) files.push(path.join(NATIVE_DIR, 'experiments/regex/fixtures', `${name}.js`));

/** @param {{ line: number, column: number, message: string }} finding @param {string|null} rule */
const key = (finding, rule) => `${finding.line}:${finding.column} ${finding.message} ${rule}`;

let differ = 0;
let total = 0;
let skipped = 0;
for (const file of files) {
  // eslint-disable-next-line n/no-sync -- a measurement, one file at a time
  const text = readFileSync(file, 'utf8');
  /** @type {string[]|undefined} */
  let eslint;
  for (const extra of [[], [{ languageOptions: { sourceType: /** @type {const} */ ('commonjs') } }]]) {
    const messages = linter.verify(text, [...config, ...extra], { allowInlineConfig: false, filename: `x${path.extname(file)}` });
    if (messages.some(message => message.fatal)) continue;
    eslint = messages.filter(message => message.ruleId && RULES.has(message.ruleId)).map(message => key(message, message.ruleId)).toSorted();
    break;
  }
  /** @type {string[]} */
  const unchecked = [];
  const ours = [...checkMisleading([file], unchecked), ...checkBackreferences([file]), ...checkInvalidRegexp([file]), ...checkUselessEscapes([file])];
  if (!eslint || unchecked.length) {
    skipped++;
    continue;
  }
  total += eslint.length;
  const mine = ours.map(finding => key(finding, finding.rule)).toSorted();
  if (JSON.stringify(eslint) !== JSON.stringify(mine)) {
    differ++;
    console.log(path.relative(NATIVE_DIR, file), eslint.filter(entry => !mine.includes(entry)), mine.filter(entry => !eslint?.includes(entry)));
  }
}
console.log(`${files.length} files: ${total} findings, ${differ} files differ, ${skipped} left out`);
if (differ) process.exitCode = 1;
