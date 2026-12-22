// Evidence for neostandard-native's no-undef owner (ADR 0022): the shipped checker,
// neostandard/no-undef.js, against ESLint's no-undef under neostandard, compared per (file, line)
// as multisets on the differential's corpora (fixtures, real code), on ESLint's own tests for
// no-undef (upstream-snippets.js; the network on first run), and on those snippets' parenthesis
// and comment variants (sweep-variants.js), as the ports are (ADR 0020). Also writes
// neostandard/globals.d.ts, which the checker reads.
//
// Every difference is listed with a label from labelOf(): the class of difference, whose verdict
// (match ESLint, policy, improvement, engine defect) is recorded in VERDICTS and LEDGER.md.
// TypeScript's suppression comments are neutralized, as ESLint runs with inline config off.
//
//   node native/tools/no-undef-evidence.js [--out evidence/no-undef.json]

import {
  mkdir, readFile, rm, writeFile,
} from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';

import ts from 'typescript';

import { checkNoUndef } from '../neostandard/no-undef.js';
import { digestFiles } from './digests.js';
import { installed, lockfiles } from './evidence.js';
import { globalsDeclaration } from './no-undef-globals.js';
import { commentVariants, parenVariants } from './sweep-variants.js';
import { codesOf, testFileOf } from './upstream-snippets.js';
import {
  fixtureCorpus, NATIVE_DIR, realCorpus, REPO_ROOT, runEslint,
} from './differential.js';

const CHECKER = path.join(NATIVE_DIR, 'neostandard/no-undef.js');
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

/**
 * @param {Map<string, number>} expected
 * @param {Map<string, number>} actual
 */
async function compare (expected, actual) {
  let agree = 0;
  let eslint = 0;
  /** @type {Array<{ at: string, label: string }>} */
  const missed = [];
  /** @type {Array<{ at: string, label: string }>} */
  const extra = [];
  for (const key of [...new Set([...expected.keys(), ...actual.keys()])].toSorted()) {
    const a = expected.get(key) ?? 0;
    const b = actual.get(key) ?? 0;
    eslint += a;
    agree += Math.min(a, b);
    for (let index = b; index < a; index += 1) missed.push({ at: key, label: await labelOf(key, 'missed') });
    for (let index = a; index < b; index += 1) extra.push({ at: key, label: await labelOf(key, 'extra') });
  }
  return {
    agree, eslint, extra, missed,
  };
}

/**
 * @param {string} name
 * @param {string[]} files
 */
async function measure (name, files) {
  const eslint = await runEslint(files, ['no-undef']);
  const unparsable = new Set(eslint.unparsable);
  const usable = files.filter(file => !unparsable.has(file));
  /** @type {Map<string, number>} */
  const found = new Map();
  for (const { file, line } of checkNoUndef(usable, { readFile: file => ts.sys.readFile(file) === undefined ? undefined : neutralize(/** @type {string} */ (ts.sys.readFile(file))) })) {
    const key = `${path.relative(REPO_ROOT, file)}:${line}`;
    found.set(key, (found.get(key) ?? 0) + 1);
  }
  return {
    corpus: { excludedUnparsable: unparsable.size, files: usable.length, name },
    ...(await compare(eslint.findings.get('no-undef') ?? new Map(), found)),
  };
}

const { values } = parseArgs({ options: { out: { type: 'string' } } });
await writeFile(GLOBALS, await globalsDeclaration());
/**
 * Writes each snippet to its own file under .work/no-undef-evidence/<name>/.
 *
 * @param {string} name
 * @param {string[]} codes
 * @returns {Promise<string[]>}
 */
async function snippetFiles (name, codes) {
  const dir = path.join(NATIVE_DIR, '.work/no-undef-evidence', name);
  await rm(dir, { force: true, recursive: true });
  await mkdir(dir, { recursive: true });
  /** @type {string[]} */
  const files = [];
  for (const code of codes) {
    const file = path.join(dir, `${files.length}.js`);
    await writeFile(file, code.endsWith('\n') ? code : `${code}\n`);
    files.push(file);
  }
  return files;
}

const snippets = codesOf(await testFileOf('no-undef'));
const corpora = [
  await measure('fixtures', await fixtureCorpus()),
  await measure('real', await realCorpus()),
  await measure('eslint-tests', await snippetFiles('eslint-tests', snippets)),
  await measure('parens-sweep', await snippetFiles('parens-sweep', snippets.flatMap(code => parenVariants(code)))),
  await measure('comments-sweep', await snippetFiles('comments-sweep', snippets.flatMap(code => commentVariants(code)))),
];
/** @type {Record<string, number>} */
const labels = {};
for (const { extra, missed } of corpora) {
  for (const { label } of [...missed, ...extra]) labels[label] = (labels[label] ?? 0) + 1;
}
const report = {
  corpora,
  inputs: await digestFiles([...(await fixtureCorpus()), CHECKER, GLOBALS, ...lockfiles()]),
  labels,
  rule: 'no-undef',
  verdicts: VERDICTS,
  versions: { eslint: installed.eslint, neostandard: installed.neostandard, typescript: installed.typescript },
};
if (values.out) await writeFile(path.resolve(NATIVE_DIR, values.out), `${JSON.stringify(report, undefined, 2)}\n`);
for (const { agree, corpus, eslint, extra, missed } of corpora) {
  process.stdout.write(`${corpus.name}: ${corpus.files} files, ESLint ${eslint}, agree ${agree}, missed ${missed.length}, extra ${extra.length}\n`);
}
process.stdout.write(`labels ${JSON.stringify(labels)}\n`);
