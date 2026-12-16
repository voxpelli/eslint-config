// How much of neostandard's scope and control-flow residual does the TypeScript checker
// cover, and at what cost? An experiment for ADR 0021: it writes no evidence and changes no
// ledger.
//
//   node native/experiments/tsc/measure.mjs [--out <file>]

import { writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';

import ts from 'typescript';

import { fixtureCorpus, realCorpus, runEslint } from '../../tools/differential.js';
import {
  compare, MAPPING, runTsc, statusFor,
} from '../../tools/tsc-coverage.js';

/** The 16 rules the post-ESLint proposal sorts under scope and control flow, plus no-fallthrough. */
const RULES = [
  'no-class-assign', 'no-const-assign', 'no-func-assign', 'no-import-assign', 'no-redeclare',
  'no-undef', 'no-unmodified-loop-condition', 'no-unused-vars', 'no-use-before-define',
  'prefer-const', 'no-obj-calls',
  'array-callback-return', 'constructor-super', 'no-this-before-super', 'no-unreachable',
  'n/process-exit-as-throw',
  'no-fallthrough',
];

/** @type {typeof MAPPING} */
const EXTRA = {
  'array-callback-return': { codes: [7030], compilerOptions: { noImplicitReturns: true }, note: 'TS7030 not all code paths return a value (noImplicitReturns); it checks every function, not only array callbacks' },
  'no-fallthrough': { codes: [7029], compilerOptions: { noFallthroughCasesInSwitch: true }, note: 'TS7029 fallthrough case in switch (noFallthroughCasesInSwitch)' },
};

/** Rules with no TypeScript diagnostic to map: their ESLint findings are still counted. */
const NO_COUNTERPART = {
  'n/process-exit-as-throw': 'not a diagnostic: it marks process.exit() as ending code paths for other rules, and reports nothing (UPSTREAM.md U9)',
  'no-unmodified-loop-condition': 'TypeScript has no diagnostic for a loop condition that is never modified',
  'prefer-const': 'TypeScript has no diagnostic for a let that is never reassigned',
};

/** @type {typeof MAPPING} */
const mapping = Object.fromEntries(RULES.filter(rule => !(rule in NO_COUNTERPART)).map(rule => [rule, MAPPING[rule] ?? EXTRA[rule]]));
for (const [rule, value] of Object.entries(mapping)) if (!value) throw new Error(`No mapping for ${rule}`);

/**
 * @param {string} name
 * @param {string[]} files
 */
async function measure (name, files) {
  let started = performance.now();
  const eslint = await runEslint(files, RULES);
  const eslintMs = Math.round(performance.now() - started);
  const unparsable = new Set(eslint.unparsable);
  const usable = files.filter(file => !unparsable.has(file));
  const stats = { diagnostics: 0, mapped: 0 };
  started = performance.now();
  const tsc = await runTsc(usable, mapping, stats);
  const tscMs = Math.round(performance.now() - started);
  return {
    corpus: { excludedUnparsable: unparsable.size, files: usable.length, name },
    perRule: Object.fromEntries(RULES.map(rule => [rule, compare(eslint.findings.get(rule), tsc.get(rule))])),
    tscDiagnostics: stats,
    wallMs: { eslint: eslintMs, tsc: tscMs },
  };
}

const { values } = parseArgs({ options: { out: { type: 'string' } } });
const corpora = [await measure('fixtures', await fixtureCorpus()), await measure('real', await realCorpus())];
const report = {
  corpora,
  rules: Object.fromEntries(RULES.map(rule => [rule, rule in NO_COUNTERPART
    ? { note: NO_COUNTERPART[rule], status: 'no-counterpart' }
    : { ...mapping[rule], status: statusFor(corpora, rule) }])),
  typescript: ts.version,
};
if (values.out) await writeFile(values.out, JSON.stringify(report, undefined, 2) + '\n');
for (const [rule, { status }] of Object.entries(report.rules)) {
  const cells = corpora.map(({ corpus, perRule }) => {
    const r = perRule[rule];
    return `${corpus.name} eslint ${r?.eslint} agree ${r?.agree} miss ${r?.eslintOnlyLines} extra ${r?.tscOnlyLines}`;
  });
  console.log(rule.padEnd(30), status.padEnd(15), cells.join(' | '));
}
for (const { corpus, tscDiagnostics, wallMs } of corpora) console.log(corpus.name, corpus.files, 'files', JSON.stringify(tscDiagnostics), JSON.stringify(wallMs));
console.log('peak RSS', Math.round(process.resourceUsage().maxRSS / 1024), 'MB');
