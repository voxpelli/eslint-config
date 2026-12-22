// The measurement compares lines; this compares line and column, over every snippet reach.mjs
// was measured on (run reach.mjs first). ESLint parses each as a module, then as a script, with
// inline config off, as the referee does. Exits 1 on any difference.
//
//   node native/experiments/flow/columns.mjs

import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { Linter } from 'eslint';
import ts from 'typescript';

import { analyze } from './reach.mjs';
const linter = new Linter();
// neostandard's options: array-callback-return with allowImplicit and checkForEach off (the defaults).
const rules = { 'array-callback-return': ['error', { allowImplicit: false, checkForEach: false }], 'no-fallthrough': 'error', 'no-unreachable': 'error' };
const root = fileURLToPath(new URL('../../.work', import.meta.url));
let files = 0; let unparsable = 0; let differ = 0; let findings = 0;
for (const dir of ['flow-extra', 'flow-reach/eslint-tests', 'flow-reach/parens-sweep', 'flow-reach/comments-sweep', 'flow-reach/own-fixtures']) {
  const full = path.join(root, dir);
  const names = await readdir(full).catch(() => []);
  for (const name of names) {
    const file = path.join(full, name); const src = await readFile(file, 'utf8');
    let messages;
    for (const sourceType of ['module', 'commonjs']) {
      const out = linter.verify(src, { languageOptions: { ecmaVersion: 'latest', sourceType }, rules }, { allowInlineConfig: false });
      if (out.every(m => !m.fatal)) { messages = out; break; }
    }
    if (!messages) { unparsable++; continue; }
    files++;
    const want = messages.map(m => `${m.ruleId}@${m.line}:${m.column}`).sort().join(' ');
    const sf = ts.createSourceFile(name, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
    const r = analyze(sf); const at = (rule, p) => { const { character, line } = sf.getLineAndCharacterOfPosition(p); return `${rule}@${line + 1}:${character + 1}`; };
    const got = [...r.unreachable.map(p => at('no-unreachable', p)), ...r.fallthrough.map(p => at('no-fallthrough', p)), ...r.callbacks.map(p => at('array-callback-return', p))].sort().join(' ');
    findings += messages.length;
    if (want === got) {
      continue;
    }

    differ++; if (differ <= 8) console.log('DIFF', dir + '/' + name, '\n  eslint:', want, '\n  ours:  ', got);
  }
}
console.log({ differ, files, findings, unparsable });
if (differ || !files) process.exitCode = 1;
