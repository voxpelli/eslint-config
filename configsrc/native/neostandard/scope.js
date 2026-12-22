// Written by hand, not generated: neostandard-native's owner of the rules in RULES below
// (ADR 0024).
//
// A scope model of our own over TypeScript's parser (scope/model.js: createSourceFile only, no
// program, no type checker, no lib), and the rules ported from ESLint with neostandard's
// options (scope/rules.js; licences in scope/NOTICE.md). Each file is read on its own, as ESLint
// lints files one at a time, and every file is analysed as a module, which held for these rules
// on every corpus measured (native/tools/scope-evidence.js, evidence/scope.json).
//
// Only the file kinds that were measured (.js, .cjs, .mjs; ADR 0016) are read: ESLint keeps these
// rules for every other kind, so any other file given is skipped. --rules limits it to some of
// its rules, for a project that keeps one in ESLint (it has no suppression comment).
//
// Not done: no autofix (ESLint fixes prefer-const), no suppression comments (ESLint's
// `eslint-disable` comments do not reach it).
//
//   node scope.js [--rules prefer-const,no-redeclare] <file>...
//     prints file:line:column  message  rule, and exits 1 on any finding

import { readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { analyze, parse } from './scope/model.js';
import {
  noClassAssign, noConstAssign, noFuncAssign, noRedeclare, noUseBeforeDefine, preferConst,
} from './scope/rules.js';

/** @typedef {{ file: string, line: number, column: number, rule: string, message: string }} Finding */

/**
 * The rules, with ESLint's message for each reported identifier.
 *
 * @type {Record<string, { run: (variables: import('./scope/model.js').Variable[]) => import('typescript').Identifier[], message: (name: string) => string }>}
 */
export const RULES = {
  'no-class-assign': { message: name => `'${name}' is a class.`, run: noClassAssign },
  'no-const-assign': { message: name => `'${name}' is constant.`, run: noConstAssign },
  'no-func-assign': { message: name => `'${name}' is a function.`, run: noFuncAssign },
  'no-redeclare': { message: name => `'${name}' is already defined.`, run: noRedeclare },
  'no-use-before-define': { message: name => `'${name}' was used before it was defined.`, run: noUseBeforeDefine },
  'prefer-const': { message: name => `'${name}' is never reassigned. Use 'const' instead.`, run: preferConst },
};

/** The file kinds the owner reads: the measured ones (ADR 0016). tools/ledger.js checks the list. */
export const KINDS = ['.js', '.cjs', '.mjs'];

/**
 * @param {string[]} files absolute paths; those of other kinds than KINDS are skipped
 * @param {{ readFile?: (file: string) => string, rules?: string[] }} [options]
 * @returns {Finding[]}
 */
export function checkScope (files, { readFile = file => readFileSync(file, 'utf8'), rules = Object.keys(RULES) } = {}) {
  const unknown = rules.filter(rule => !(rule in RULES));
  if (unknown.length) throw new Error(`scope.js has no rule ${unknown.join(', ')}; it has ${Object.keys(RULES).join(', ')}`);
  /** @type {Finding[]} */
  const findings = [];
  for (const file of files) {
    if (!KINDS.includes(path.extname(file))) continue;
    const source = parse(file, readFile(file));
    const { variables } = analyze(source);
    for (const [rule, { message, run }] of Object.entries(RULES)) {
      if (!rules.includes(rule)) continue;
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
  const { positionals, values } = parseArgs({ allowPositionals: true, options: { rules: { type: 'string' } } });
  const findings = checkScope(positionals.map(file => path.resolve(file)), values.rules ? { rules: values.rules.split(',').map(rule => rule.trim()) } : {});
  for (const { column, file, line, message, rule } of findings) {
    process.stdout.write(`${path.relative(process.cwd(), file)}:${line}:${column}  ${message}  ${rule}\n`);
  }
  process.exitCode = findings.length > 0 ? 1 : 0;
}
