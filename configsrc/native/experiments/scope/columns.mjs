// The owner evidence compares lines; this compares line, column and message for every rule of
// neostandard/scope.js, its candidates included (ADR 0026), over the fixtures, its own, the real corpus and
// the snippets the evidence wrote (run tools/scope-evidence.js first). ESLint lints only those
// rules, with neostandard's options, as a module, then as a script, with inline config off.
// Exits 1 on any difference.
//
//   node native/experiments/scope/columns.mjs

import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { Linter } from 'eslint';
import neostandard from 'neostandard';

import { ALL, checkScope } from '../../neostandard/scope.js';
import { fixtureCorpus, realCorpus } from '../../tools/differential.js';
import { scopeFixtures } from '../../tools/owner-evidence.js';

/** @type {Record<string, unknown>} */
const settings = {};
/** @type {Record<string, unknown>} */
const globals = {};
for (const config of neostandard()) {
  Object.assign(settings, config.rules ?? {});
  Object.assign(globals, config.languageOptions?.globals ?? {});
}
const rules = Object.fromEntries(ALL.map(rule => [rule, settings[rule]]));
const missing = Object.entries(rules).filter(([, setting]) => setting === undefined).map(([rule]) => rule);
if (missing.length) throw new Error(`neostandard does not set ${missing.join(', ')}`);

const linter = new Linter();
const root = fileURLToPath(new URL('../../.work/scope-evidence', import.meta.url));
/** @type {Array<[string, string[]]>} */
const corpora = [['fixtures', await fixtureCorpus()], ['own-fixtures', await scopeFixtures()], ['real', await realCorpus()]];
for (const dir of ['eslint-tests', 'parens-sweep', 'comments-sweep']) {
  const full = path.join(root, dir);
  corpora.push([dir, (await readdir(full).catch(() => [])).map(name => path.join(full, name))]);
}
let files = 0; let unparsable = 0; let uncheckedFiles = 0; let differ = 0; let findings = 0;
for (const [dir, list] of corpora) {
  for (const file of list) {
    const text = await readFile(file, 'utf8');
    let messages;
    for (const sourceType of ['module', 'commonjs']) {
      const out = linter.verify(text, { languageOptions: { ecmaVersion: 'latest', globals, sourceType }, rules }, { allowInlineConfig: false });
      if (out.every(message => !message.fatal)) { messages = out; break; }
    }
    if (!messages) { unparsable++; continue; }
    files++;
    findings += messages.length;
    const want = messages.map(m => `${m.ruleId}@${m.line}:${m.column} ${m.message}`).toSorted().join('\n');
    /** @type {string[]} */
    const unchecked = [];
    const got = checkScope([file], { readFile: () => text, rules: ALL, unchecked })
      .map(f => `${f.rule}@${f.line}:${f.column} ${f.message}`).toSorted().join('\n');
    if (unchecked.length) { uncheckedFiles++; continue; }
    if (want === got) continue;
    differ++;
    if (differ <= 8) console.log('DIFF', `${dir}/${path.basename(file)}`, '\n  eslint:', want.replaceAll('\n', '\n          '), '\n  ours:  ', got.replaceAll('\n', '\n          '));
  }
}
console.log({ differ, files, findings, unchecked: uncheckedFiles, unparsable });
if (differ || !files) process.exitCode = 1;
