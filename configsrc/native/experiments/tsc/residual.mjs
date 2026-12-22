// Spike (D3): TypeScript on the residual rules that the first measurement left out. For each rule,
// over its own ESLint tests by snippet: how many snippets ESLint reports, how many TypeScript
// reports too, and how many TypeScript reports alone; and ESLint's findings on the real corpus.
// TypeScript's diagnostics come from a language service, so suggestion diagnostics (TS80008)
// count too. A positive control first shows that the regular-expression diagnostics fire here.
//
//   node native/experiments/tsc/residual.mjs [--out file]

import { writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';

import { Linter } from 'eslint';
import ts from 'typescript';

import { realCorpus, runEslint } from '../../tools/differential.js';
import { codesOf, testFileOf } from '../../tools/upstream-snippets.js';

/** @type {Record<string, (code: number) => boolean>} the diagnostics that stand for each rule */
const RULES = {
  'no-invalid-regexp': code => code >= 1499 && code <= 1538,
  'no-loss-of-precision': code => code === 80_008,
  'no-misleading-character-class': code => code >= 1499 && code <= 1538,
  'no-useless-backreference': code => code >= 1532 && code <= 1534,
};

/**
 * @param {string} code
 * @returns {number[]} every diagnostic code TypeScript gives the snippet as a checked JS file
 */
function diagnosticsOf (code) {
  const name = 'snippet.js';
  const service = ts.createLanguageService({
    fileExists: ts.sys.fileExists,
    getCompilationSettings: () => ({ allowJs: true, checkJs: true, lib: ['lib.esnext.d.ts'], noEmit: true, target: ts.ScriptTarget.ESNext }),
    getCurrentDirectory: () => process.cwd(),
    getDefaultLibFileName: options => ts.getDefaultLibFilePath(options),
    getScriptFileNames: () => [name],
    getScriptSnapshot: file => {
      if (file === name) return ts.ScriptSnapshot.fromString(code);
      const text = ts.sys.readFile(file);
      return text === undefined ? undefined : ts.ScriptSnapshot.fromString(text);
    },
    getScriptVersion: () => '1',
    readFile: ts.sys.readFile,
  });
  return [
    ...service.getSyntacticDiagnostics(name),
    ...service.getSemanticDiagnostics(name),
    ...service.getSuggestionDiagnostics(name),
  ].map(diagnostic => diagnostic.code);
}

const CONTROLS = [
  ['/(a)\\2/u', 1533],
  ['/a/gg', 1500],
  ['/\\k<x>(?<y>a)/', 1532],
  ['const n = 9007199254740993', 80_008],
];
for (const [code, expected] of CONTROLS) {
  if (!diagnosticsOf(String(code)).includes(Number(expected))) throw new Error(`control failed: ${code} should give TS${expected}`);
}

const linter = new Linter();
/** @type {Record<string, { snippets: number, eslint: number, both: number, tscOnly: number, real?: number }>} */
const result = {};
for (const [rule, stands] of Object.entries(RULES)) {
  const counts = { both: 0, eslint: 0, snippets: 0, tscOnly: 0 };
  for (const code of codesOf(await testFileOf(rule))) {
    let messages;
    for (const sourceType of /** @type {const} */ (['module', 'commonjs'])) {
      const out = linter.verify(code, { languageOptions: { ecmaVersion: 'latest', sourceType }, rules: { [rule]: 'error' } }, { allowInlineConfig: false });
      if (out.every(message => !message.fatal)) {
        messages = out;
        break;
      }
    }
    if (!messages) continue;
    counts.snippets += 1;
    const byEslint = messages.length > 0;
    const byTsc = diagnosticsOf(code).some(diagnostic => stands(diagnostic));
    if (byEslint) counts.eslint += 1;
    if (byEslint && byTsc) counts.both += 1;
    if (!byEslint && byTsc) counts.tscOnly += 1;
  }
  result[rule] = counts;
}

const realRules = [...Object.keys(RULES), 'n/no-deprecated-api'];
const real = await runEslint(await realCorpus(), realRules);
for (const rule of realRules) {
  let total = 0;
  for (const count of (real.findings.get(rule) ?? new Map()).values()) total += count;
  result[rule] = { ...(result[rule] ?? { both: 0, eslint: 0, snippets: 0, tscOnly: 0 }), real: total };
}

console.log(`controls: ${CONTROLS.length} of ${CONTROLS.length} fire`);
console.table(result);
const { values } = parseArgs({ options: { out: { type: 'string' } } });
if (values.out) await writeFile(values.out, `${JSON.stringify({ controls: CONTROLS.length, result, typescript: ts.version }, undefined, 2)}\n`);
