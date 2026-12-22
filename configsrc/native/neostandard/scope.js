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
//     prints file:line:column  message  rule, and exits 1 on any finding, 2 on a file it could
//     not check (stack overflow on very deep nesting, or a member name TypeScript's parser
//     misreads: misread.js)

import { readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { hasMisreadMember, uncheckedMessage } from './misread.js';
import { flowFindings } from './scope/flow.js';
import { analyze, parse, Variable } from './scope/model.js';
import {
  assignedUnused, importMemberWrites, importWriteNode, noClassAssign, noConstAssign, noFuncAssign, noImportAssign, noObjCalls, noRedeclare, noUnmodifiedLoopCondition, noUnusedVars, noUseBeforeDefine, preferConst,
} from './scope/rules.js';

/**
 * The globals ESLint configures under neostandard (its es2022 builtins and neostandard's
 * globals), from the list the TypeScript owner reads for no-undef (globals.d.ts, generated and
 * measured by tools/tsc-owner-evidence.js).
 */
const GLOBALS = new Set([...readFileSync(new URL('globals.d.ts', import.meta.url), 'utf8').matchAll(/^declare var (\S+): any;$/gmu)].map(match => match[1]));

/**
 * ESLint resolves the references no declaration takes to the configured globals of the same name:
 * those globals as variables (the model has none).
 *
 * @param {import('./scope/model.js').Scope} module
 * @returns {Variable[]}
 */
const configuredGlobals = (module) => {
  /** @type {Map<string, Variable>} */
  const byName = new Map();
  for (const reference of module.through) {
    const { text } = reference.identifier;
    if (!GLOBALS.has(text)) continue;
    const variable = byName.get(text) ?? new Variable(text, module);
    byName.set(text, variable);
    variable.references.push(reference);
  }
  return [...byName.values()];
};

/** @typedef {{ file: string, line: number, column: number, rule: string, message: string }} Finding */

/**
 * The rules, with ESLint's message for each reported identifier.
 *
 * @type {Record<string, { run: (variables: Variable[], module: import('./scope/model.js').Scope) => import('typescript').Identifier[], message: (name: string, identifier: import('typescript').Identifier) => string, at?: (identifier: import('typescript').Identifier) => import('typescript').Node }>}
 */
export const RULES = {
  'no-class-assign': { message: name => `'${name}' is a class.`, run: noClassAssign },
  'no-const-assign': { message: name => `'${name}' is constant.`, run: noConstAssign },
  'no-func-assign': { message: name => `'${name}' is a function.`, run: noFuncAssign },
  'no-import-assign': {
    at: identifier => importWriteNode.get(identifier) ?? identifier,
    message: (name, identifier) => (importMemberWrites.has(identifier) ? `The members of '${name}' are read-only.` : `'${name}' is read-only.`),
    run: noImportAssign,
  },
  'no-redeclare': { message: name => `'${name}' is already defined.`, run: noRedeclare },
  'no-unmodified-loop-condition': { message: name => `'${name}' is not modified in this loop.`, run: (variables, module) => noUnmodifiedLoopCondition([...variables, ...configuredGlobals(module)]) },
  'no-unused-vars': { message: (name, identifier) => `'${name}' is ${assignedUnused.has(identifier) ? 'assigned a value' : 'defined'} but never used.`, run: noUnusedVars },
  'no-use-before-define': { message: name => `'${name}' was used before it was defined.`, run: noUseBeforeDefine },
  'prefer-const': { message: name => `'${name}' is never reassigned. Use 'const' instead.`, run: preferConst },
};

/**
 * Rules that report their own nodes and messages: one call may be reported more than once.
 *
 * @type {Record<string, (variables: Variable[], module: import('./scope/model.js').Scope) => Array<{ at: import('typescript').Node, message: string }>>}
 */
export const NODE_RULES = {
  'no-obj-calls': (variables, module) => noObjCalls(variables, new Map(configuredGlobals(module).map(variable => [variable.name, variable]))),
};

/**
 * The rules of the reachability pass (scope/flow.js), which reports with its own messages. It runs
 * only when one of them is asked for.
 */
export const FLOW_RULES = { 'array-callback-return': true, 'no-fallthrough': true, 'no-unreachable': true };

/**
 * Rules built and measured but not owned: run only when --rules names them, so the distribution
 * keeps them in ESLint until the maintainer decides (ADR 0026; STATUS decision 4).
 */
export const CANDIDATES = new Set(['no-import-assign', 'no-obj-calls', 'no-unmodified-loop-condition', 'no-unused-vars', ...Object.keys(FLOW_RULES)]);

/** Every rule the owner has, owned or not. */
export const ALL = [...Object.keys(RULES), ...Object.keys(NODE_RULES), ...Object.keys(FLOW_RULES)];

/** The rules run when --rules is not given: the owned ones. */
export const OWNED = ALL.filter(rule => !CANDIDATES.has(rule));

/** The file kinds the owner reads: the measured ones (ADR 0016). tools/ledger.js checks the list. */
export const KINDS = ['.js', '.cjs', '.mjs'];

/**
 * @param {string[]} files absolute paths; those of other kinds than KINDS are skipped
 * @param {{ readFile?: (file: string) => string, rules?: string[], unchecked?: string[] }} [options]
 *   unchecked: collects the files that could not be checked; without it, such a file throws
 * @returns {Finding[]}
 */
export function checkScope (files, options = {}) {
  const { readFile = file => readFileSync(file, 'utf8'), rules = OWNED } = options;
  /** @type {string[]} */
  const unchecked = options.unchecked ?? [];
  const unknown = rules.filter(rule => !ALL.includes(rule));
  if (unknown.length) throw new Error(`scope.js has no rule ${unknown.join(', ')}; it has ${ALL.join(', ')}`);
  const scopeRules = rules.filter(rule => rule in RULES || rule in NODE_RULES);
  const flowRules = rules.filter(rule => rule in FLOW_RULES);
  /** @type {Finding[]} */
  const findings = [];
  for (const file of files) {
    if (!KINDS.includes(path.extname(file))) continue;
    // TypeScript's parser and our model recurse, and overflow the stack on very deep nesting
    // (about 1,000 nested functions) where ESLint does not: such a file is reported as unchecked.
    /** @type {Finding[]} */
    const found = [];
    try {
      const source = parse(file, readFile(file));
      if (hasMisreadMember(source)) {
        unchecked.push(file);
        continue;
      }
      const { module, variables } = scopeRules.length ? analyze(source) : { module: undefined, variables: [] };
      for (const [rule, { at, message, run }] of Object.entries(RULES)) {
        if (!scopeRules.includes(rule)) continue;
        for (const identifier of run(variables, /** @type {import('./scope/model.js').Scope} */ (module))) {
          const { character, line } = source.getLineAndCharacterOfPosition((at ? at(identifier) : identifier).getStart(source));
          found.push({
            column: character + 1, file, line: line + 1, message: message(identifier.text, identifier), rule,
          });
        }
      }
      for (const [rule, run] of Object.entries(NODE_RULES)) {
        if (!scopeRules.includes(rule)) continue;
        for (const { at, message } of run(variables, /** @type {import('./scope/model.js').Scope} */ (module))) {
          const { character, line } = source.getLineAndCharacterOfPosition(at.getStart(source));
          found.push({
            column: character + 1, file, line: line + 1, message, rule,
          });
        }
      }
      if (flowRules.length) {
        for (const { at, message, rule } of flowFindings(source, flowRules)) {
          const { character, line } = source.getLineAndCharacterOfPosition(at);
          found.push({
            column: character + 1, file, line: line + 1, message, rule,
          });
        }
      }
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      unchecked.push(file);
      continue;
    }
    findings.push(...found);
  }
  if (unchecked.length && !options.unchecked) throw new Error(`scope.js could not check ${unchecked.join(', ')} (stack overflow on deep nesting, or a member name TypeScript's parser misreads; ESLint can)`);
  return findings.toSorted((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.column - b.column);
}

// Run as a command, also through a symlink (an installed package can be one).
if (process.argv[1] && realpathSync(path.resolve(process.argv[1])) === fileURLToPath(import.meta.url)) {
  const { positionals, values } = parseArgs({ allowPositionals: true, options: { rules: { type: 'string' } } });
  /** @type {string[]} */
  const unchecked = [];
  const findings = checkScope(positionals.map(file => path.resolve(file)), { unchecked, ...(values.rules ? { rules: values.rules.split(',').map(rule => rule.trim()) } : {}) });
  for (const { column, file, line, message, rule } of findings) {
    process.stdout.write(`${path.relative(process.cwd(), file)}:${line}:${column}  ${message}  ${rule}\n`);
  }
  for (const file of unchecked) process.stderr.write(`${uncheckedMessage(path.relative(process.cwd(), file), readFileSync(file, 'utf8'), 'could not check')}\n`);
  process.exitCode = unchecked.length > 0 ? 2 : (findings.length > 0 ? 1 : 0);
}
