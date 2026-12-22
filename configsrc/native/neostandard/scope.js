// Written by hand, not generated: neostandard-native's owner of `prefer-const`, `no-redeclare`
// and `no-use-before-define` (ADR 0024).
//
// A scope model of our own over TypeScript's parser (scope/model.js: createSourceFile only, no
// program, no type checker, no lib), and the three rules ported from ESLint with neostandard's
// options (scope/rules.js; licences in scope/NOTICE.md). Each file is read on its own, as ESLint
// lints files one at a time, and every file is analysed as a module, which held for these rules
// on every corpus measured (native/tools/scope-evidence.js, evidence/scope.json).
//
// Not done: no autofix (ESLint fixes prefer-const), no suppression comments (ESLint's
// `eslint-disable` comments do not reach it), and only the file kinds the ast-grep ports read
// (.js, .cjs, .mjs; ADR 0016).
//
//   node scope.js <file>...     prints file:line:column  message  rule, and exits 1 on any finding

import { readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { analyze, parse } from './scope/model.js';
import { noRedeclare, noUseBeforeDefine, preferConst } from './scope/rules.js';

/** @typedef {{ file: string, line: number, column: number, rule: string, message: string }} Finding */

/**
 * The rules, with ESLint's message for each reported identifier.
 *
 * @type {Record<string, { run: (variables: import('./scope/model.js').Variable[]) => import('typescript').Identifier[], message: (name: string) => string }>}
 */
export const RULES = {
  'no-redeclare': { message: name => `'${name}' is already defined.`, run: noRedeclare },
  'no-use-before-define': { message: name => `'${name}' was used before it was defined.`, run: noUseBeforeDefine },
  'prefer-const': { message: name => `'${name}' is never reassigned. Use 'const' instead.`, run: preferConst },
};

/**
 * @param {string[]} files absolute paths
 * @param {{ readFile?: (file: string) => string }} [options]
 * @returns {Finding[]}
 */
export function checkScope (files, { readFile = file => readFileSync(file, 'utf8') } = {}) {
  /** @type {Finding[]} */
  const findings = [];
  for (const file of files) {
    const source = parse(file, readFile(file));
    const { variables } = analyze(source);
    for (const [rule, { message, run }] of Object.entries(RULES)) {
      for (const identifier of run(variables)) {
        const { character, line } = source.getLineAndCharacterOfPosition(identifier.getStart(source));
        findings.push({
          column: character + 1, file, line: line + 1, message: message(identifier.text), rule,
        });
      }
    }
  }
  return findings.toSorted((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.column - b.column);
}

// Run as a command, also through a symlink (an installed package can be one).
if (process.argv[1] && realpathSync(path.resolve(process.argv[1])) === fileURLToPath(import.meta.url)) {
  const findings = checkScope(process.argv.slice(2).map(file => path.resolve(file)));
  for (const { column, file, line, message, rule } of findings) {
    process.stdout.write(`${path.relative(process.cwd(), file)}:${line}:${column}  ${message}  ${rule}\n`);
  }
  process.exitCode = findings.length > 0 ? 1 : 0;
}
