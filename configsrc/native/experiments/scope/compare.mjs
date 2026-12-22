// Runs the scope spike's rules and ESLint over the differential's corpora and compares them
// per rule, as multisets of (file, line).
//
// The fourth corpus is ESLint's own rule tests for the three rules (needs the network on first run).
//
//   node native/experiments/scope/compare.mjs [--out <file>] [--show <n>] [--sweep]

import {
  mkdir, readdir, readFile, rm, writeFile,
} from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { noRedeclare, noUseBeforeDefine, preferConst } from './rules.mjs';
import { analyze, parse } from './scope.mjs';
import {
  fixtureCorpus, NATIVE_DIR, realCorpus, REPO_ROOT, runEslint,
} from '../../tools/differential.js';
import { commentVariants, parenVariants } from '../../tools/sweep-variants.js';
import { codesOf, testFileOf } from '../../tools/upstream-snippets.js';

/** @type {Record<string, typeof preferConst>} */
const RULES = { 'no-redeclare': noRedeclare, 'no-use-before-define': noUseBeforeDefine, 'prefer-const': preferConst };

/**
 * @param {Map<string, number>} counts
 * @returns {number}
 */
const total = counts => counts.values().reduce((sum, count) => sum + count, 0);

/**
 * @param {Map<string, number>} expected
 * @param {Map<string, number>} actual
 */
function compare (expected, actual) {
  let agree = 0;
  /** @type {string[]} */
  const missed = [];
  /** @type {string[]} */
  const extra = [];
  for (const key of new Set([...expected.keys(), ...actual.keys()])) {
    const a = expected.get(key) ?? 0;
    const b = actual.get(key) ?? 0;
    agree += Math.min(a, b);
    for (let index = b; index < a; index += 1) missed.push(key);
    for (let index = a; index < b; index += 1) extra.push(key);
  }
  return {
    agree, eslint: total(expected), extra: extra.toSorted(), missed: missed.toSorted(), spike: total(actual),
  };
}

/**
 * @param {string} name
 * @param {string[]} files
 */
async function measure (name, files) {
  const eslint = await runEslint(files, Object.keys(RULES));
  const unparsable = new Set(eslint.unparsable);
  const usable = files.filter(file => !unparsable.has(file));
  /** @type {Map<string, Map<string, number>>} */
  const spike = new Map(Object.keys(RULES).map(rule => [rule, new Map()]));
  const started = performance.now();
  for (const file of usable) {
    const source = parse(file, await readFile(file, 'utf8'));
    const { variables } = analyze(source);
    for (const [rule, run] of Object.entries(RULES)) {
      const found = spike.get(rule) ?? new Map();
      for (const line of run(source, variables)) {
        const key = `${path.relative(REPO_ROOT, file)}:${line}`;
        found.set(key, (found.get(key) ?? 0) + 1);
      }
    }
  }
  const spikeMs = Math.round(performance.now() - started);
  return {
    corpus: { commonjs: eslint.commonjs.length, excludedUnparsable: unparsable.size, files: usable.length, name },
    perRule: Object.fromEntries(Object.keys(RULES).map(rule => [rule, compare(eslint.findings.get(rule) ?? new Map(), spike.get(rule) ?? new Map())])),
    spikeMs,
  };
}

const { values } = parseArgs({ options: { out: { type: 'string' }, show: { 'default': '15', type: 'string' }, sweep: { type: 'boolean' } } });
const SPIKE_FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const spikeFixtures = (await readdir(SPIKE_FIXTURES)).toSorted().map(file => path.join(SPIKE_FIXTURES, file));
// ESLint's own tests for the three rules (tools/upstream-snippets.js), each snippet a file, every
// rule run on every snippet. Snippets ESLint cannot parse (TypeScript, JSX, sloppy mode) drop out.
const upstreamDir = path.join(NATIVE_DIR, '.work/scope-upstream');
await rm(upstreamDir, { force: true, recursive: true });
/** @type {string[]} */
const upstreamFiles = [];
for (const rule of Object.keys(RULES)) {
  await mkdir(path.join(upstreamDir, rule), { recursive: true });
  for (const [index, code] of codesOf(await testFileOf(rule)).entries()) {
    const file = path.join(upstreamDir, rule, `${index}.js`);
    await writeFile(file, code.endsWith('\n') ? code : `${code}\n`);
    upstreamFiles.push(file);
  }
}
const corpora = [
  await measure('fixtures', await fixtureCorpus()),
  await measure('spike-fixtures', spikeFixtures),
  await measure('real', await realCorpus()),
  await measure('eslint-tests', upstreamFiles),
];
// --sweep: the parenthesis and comment variants (tools/sweep-variants.js) of the spike's fixtures
// and of ESLint's test snippets, each variant a file, compared the same way.
if (values.sweep) {
  for (const [name, variantsOf] of /** @type {const} */ ([['parens', parenVariants], ['comments', commentVariants]])) {
    const dir = path.join(NATIVE_DIR, `.work/scope-${name}`);
    await rm(dir, { force: true, recursive: true });
    await mkdir(dir, { recursive: true });
    /** @type {string[]} */
    const variantFiles = [];
    for (const original of [...spikeFixtures, ...upstreamFiles]) {
      const extension = path.extname(original);
      for (const variant of variantsOf(await readFile(original, 'utf8'))) {
        const file = path.join(dir, `${variantFiles.length}${extension}`);
        await writeFile(file, variant);
        variantFiles.push(file);
      }
    }
    corpora.push(await measure(`${name}-sweep`, variantFiles));
  }
}
// A fixture ESLint cannot parse would drop out of the comparison unseen.
const unparsableFixtures = corpora.filter(({ corpus }) => ['fixtures', 'spike-fixtures'].includes(corpus.name) && corpus.excludedUnparsable > 0);
if (unparsableFixtures.length) {
  process.exitCode = 1;
  process.stderr.write(`ESLint cannot parse some fixtures: ${unparsableFixtures.map(({ corpus }) => `${corpus.name} (${corpus.excludedUnparsable})`).join(', ')}\n`);
}
if (values.out) await writeFile(values.out, JSON.stringify({ corpora }, undefined, 2) + '\n');
const show = Number(values.show);
for (const { corpus, perRule, spikeMs } of corpora) {
  process.stdout.write(`${corpus.name}: ${corpus.files} files (${corpus.commonjs} as CommonJS), spike ${spikeMs} ms\n`);
  for (const [rule, result] of Object.entries(perRule)) {
    process.stdout.write(`  ${rule}: eslint ${result.eslint}, spike ${result.spike}, agree ${result.agree}, missed ${result.missed.length}, extra ${result.extra.length}\n`);
    for (const key of result.missed.slice(0, show)) process.stdout.write(`    missed ${key}\n`);
    for (const key of result.extra.slice(0, show)) process.stdout.write(`    extra  ${key}\n`);
  }
}
