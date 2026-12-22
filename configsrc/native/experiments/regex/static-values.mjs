// Experiment, not shipped: how many `RegExp(…)` patterns eslint-utils' getStaticValue resolves
// that the experiment's own evaluator (misleading.mjs's staticValue) does not, on the real corpus
// and every snippet measure.mjs wrote. A throwaway ESLint rule finds the calls with eslint-utils'
// own ReferenceTracker and getStaticValue; a miss here would be under-reporting by any of the
// three rules that read calls, whether or not a corpus has a finding there.
//
//   node native/experiments/regex/measure.mjs && node native/experiments/regex/static-values.mjs

import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

import { Linter } from 'eslint';
import neostandard from 'neostandard';

import { NATIVE_DIR, realCorpus } from '../../tools/differential.js';
import { readRegexFile, staticValue } from './misleading.mjs';

const fromEslint = createRequire(createRequire(import.meta.url).resolve('eslint'));
const { CALL, CONSTRUCT, getStaticValue, ReferenceTracker } = fromEslint('@eslint-community/eslint-utils');

/** @type {import('eslint').Rule.RuleModule} */
const probe = {
  create: context => ({
    Program (node) {
      const scope = context.sourceCode.getScope(node);
      for (const { node: call } of new ReferenceTracker(scope).iterateGlobalReferences({ RegExp: { [CALL]: true, [CONSTRUCT]: true } })) {
        const [pattern] = /** @type {import('estree').CallExpression} */ (call).arguments;
        if (!pattern) continue;
        const isStatic = (pattern.type === 'Literal' && 'regex' in pattern) || getStaticValue(pattern, scope) !== null;
        context.report({ message: `${isStatic ? 'static' : 'dynamic'} ${pattern.type}`, node: call });
      }
    },
  }),
};

const linter = new Linter();
const config = [...neostandard({ noStyle: true }), { plugins: { probe: { rules: { calls: probe } } }, rules: { 'probe/calls': 'error' } }];
const SNIPPETS = path.join(NATIVE_DIR, '.work/regex-experiment');
/** @type {Record<string, string[]>} */
const corpora = { real: [...(await realCorpus())], snippets: [] };
// eslint-disable-next-line n/no-sync -- a measurement, before any file is read
for (const file of readdirSync(SNIPPETS, { recursive: true })) if (String(file).endsWith('.js')) corpora.snippets?.push(path.join(SNIPPETS, String(file)));

let misses = 0;
for (const [name, files] of Object.entries(corpora)) {
  let resolved = 0;
  let followed = 0;
  let dynamic = 0;
  /** @type {string[]} */
  const missed = [];
  for (const file of files) {
    // eslint-disable-next-line n/no-sync -- a measurement, one file at a time
    const text = readFileSync(file, 'utf8');
    /** @type {import('eslint').Linter.LintMessage[]|undefined} */
    let messages;
    for (const extra of [[], [{ languageOptions: { sourceType: /** @type {const} */ ('commonjs') } }]]) {
      const all = linter.verify(text, [...config, ...extra], { allowInlineConfig: false, filename: `x${path.extname(file)}` });
      if (all.some(message => message.fatal)) continue;
      messages = all.filter(message => message.ruleId === 'probe/calls');
      break;
    }
    const read = readRegexFile(file);
    if (!messages || !read) continue;
    const ours = new Set();
    for (const call of read.calls) {
      if (!staticValue(call.arguments?.[0], read.scope)) continue;
      const { character, line } = read.source.getLineAndCharacterOfPosition(call.getStart(read.source));
      ours.add(`${line + 1}:${character + 1}`);
    }
    for (const message of messages) {
      if (message.message.startsWith('dynamic')) {
        dynamic++;
        continue;
      }
      resolved++;
      if (ours.has(`${message.line}:${message.column}`)) followed++;
      else missed.push(`${path.relative(NATIVE_DIR, file)}:${message.line} (${message.message.slice(7)})`);
    }
  }
  misses += missed.length;
  console.log(`${name}: ${resolved} calls with a static pattern, ${followed} followed, ${dynamic} not static`);
  for (const entry of missed) console.log(`  missed ${entry}`);
}
if (misses) process.exitCode = 1;
