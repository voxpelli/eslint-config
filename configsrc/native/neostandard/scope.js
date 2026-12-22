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
// `eslint-disable` comments do not reach it). `global` comments are read only with
// --comment-globals (comment-globals.js; off by default, STATUS decision 10).
//
//   node scope.js [--rules prefer-const,no-redeclare] [--comment-globals] <file>...
//     prints file:line:column  message  rule, and exits 1 on any finding, 2 on a file it could
//     not check (stack overflow on very deep nesting, or a member name TypeScript's parser
//     misreads: misread.js)

import { readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import ts from 'typescript';

import { commentGlobals } from './comment-globals.js';
import { hasMisreadMember, uncheckedMessage } from './misread.js';
import { flowFindings } from './scope/flow.js';
import { analyze, parse, Reference, Scope, Variable } from './scope/model.js';
import {
  assignedUnused, importMemberWrites, importWriteNode, noClassAssign, noConstAssign, noFuncAssign, noImportAssign, noObjCalls, noRedeclare, noUnmodifiedLoopCondition, noUnusedVars, noUseBeforeDefine, preferConst,
  isUsedVariable,
} from './scope/rules.js';
import { SYNTAX_RULES, syntaxFindings } from './scope/syntax.js';

/**
 * The globals ESLint configures under neostandard (its es2022 builtins and neostandard's
 * globals), from the list the TypeScript owner reads for no-undef (globals.d.ts, generated and
 * measured by tools/tsc-owner-evidence.js).
 */
const GLOBALS = new Set([...readFileSync(new URL('globals.d.ts', import.meta.url), 'utf8').matchAll(/^declare var (\S+): any;$/gmu)].map(match => match[1]));

/**
 * The `global` comments of each file read with the commentGlobals option, and only those
 * (comment-globals.js). Without it, they are not read: a project declares its globals in
 * configuration (ADR 0022 lists them as a consumer migration).
 *
 * @type {WeakMap<import('typescript').SourceFile, Map<string, import('./comment-globals.js').CommentGlobal>>}
 */
const COMMENTS = new WeakMap();
/** @type {Map<string, import('./comment-globals.js').CommentGlobal>} */
const NONE = new Map();

/**
 * ESLint resolves the references no declaration takes to the configured globals of the same name,
 * and, with the commentGlobals option, to those the file's `global` comments declare (`off` takes
 * one away): those globals as variables (the model has none).
 *
 * @param {import('./scope/model.js').Scope} module
 * @param {(name: string) => boolean} [only] the names to make
 * @returns {Variable[]}
 */
export const configuredGlobals = (module, only) => {
  const fromComments = COMMENTS.get(/** @type {import('typescript').SourceFile} */ (module.node)) ?? NONE;
  const isGlobal = (/** @type {string} */ name) => {
    const comment = fromComments.get(name);
    return comment ? comment.value !== 'off' : GLOBALS.has(name);
  };
  // eslint-scope's global scope, above the module scope: code in the file is never in it.
  const global = new Scope('module', module.node, undefined);
  /** @type {Map<string, Variable>} */
  const byName = new Map();
  for (const reference of module.through) {
    const { text } = reference.identifier;
    if (!isGlobal(text) || (only && !only(text))) continue;
    const variable = byName.get(text) ?? new Variable(text, global);
    byName.set(text, variable);
    // A copy resolved to the global, as ESLint resolves it; the model's own stays unresolved.
    variable.references.push(Object.assign(Object.create(Reference.prototype), reference, { resolved: variable }));
  }
  return [...byName.values()];
};

/**
 * eslint-scope declares `arguments` in every function but an arrow function; the model declares
 * no such variable, so its references reach the module unresolved. Those variables, from them.
 *
 * @param {import('./scope/model.js').Scope} module
 * @returns {Variable[]}
 */
const implicitArguments = (module) => {
  /** @type {Map<import('./scope/model.js').Scope, Variable>} */
  const byFunction = new Map();
  for (const reference of module.through) {
    if (reference.identifier.text !== 'arguments') continue;
    let scope = /** @type {import('./scope/model.js').Scope|undefined} */ (reference.from);
    while (scope && !(scope.kind === 'function' && !ts.isArrowFunction(scope.node))) scope = scope.parent;
    if (!scope) continue;
    const variable = byFunction.get(scope) ?? new Variable('arguments', scope);
    byFunction.set(scope, variable);
    variable.references.push(Object.assign(Object.create(Reference.prototype), reference, { resolved: variable }));
  }
  return [...byFunction.values()];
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
  'no-unmodified-loop-condition': { message: name => `'${name}' is not modified in this loop.`, run: (variables, module) => noUnmodifiedLoopCondition([...variables, ...implicitArguments(module), ...configuredGlobals(module)]) },
  'no-unused-vars': { message: (name, identifier) => `'${name}' is ${assignedUnused.has(identifier) ? 'assigned a value' : 'defined'} but never used.`, run: noUnusedVars },
  'no-use-before-define': { message: name => `'${name}' was used before it was defined.`, run: noUseBeforeDefine },
  'prefer-const': { message: name => `'${name}' is never reassigned. Use 'const' instead.`, run: preferConst },
};

/**
 * Rules that report their own nodes and messages: one call may be reported more than once.
 *
 * @type {Record<string, (variables: Variable[], module: import('./scope/model.js').Scope) => Array<{ at: import('typescript').Node|number, message: string }>>}
 */
export const NODE_RULES = {
  // With the commentGlobals option, ESLint's no-unused-vars also reports a global a `global`
  // comment declares and nothing reads, at its name in the comment.
  'no-unused-vars': (_variables, module) => {
    const declared = [...COMMENTS.get(/** @type {import('typescript').SourceFile} */ (module.node)) ?? NONE].filter(([, { value }]) => value !== 'off');
    if (!declared.length) return [];
    const names = new Set(declared.map(([name]) => name));
    const used = new Set(configuredGlobals(module, name => names.has(name)).filter(variable => isUsedVariable(variable)).map(variable => variable.name));
    return declared.filter(([name]) => !used.has(name)).map(([name, { at }]) => ({ at, message: `'${name}' is defined but never used.` }));
  },
  // With the commentGlobals option, ESLint's no-redeclare also reports a global declared again in
  // a later `global` comment, at its name there (its getDeclarations: the global scope holds only
  // the comments' globals, as neostandard sets builtinGlobals: false).
  'no-redeclare': (_variables, module) => [...COMMENTS.get(/** @type {import('typescript').SourceFile} */ (module.node)) ?? NONE]
    .filter(([, { value }]) => value !== 'off')
    .flatMap(([name, { comments }]) => comments.slice(1).map(at => ({ at, message: `'${name}' is already defined.` }))),
  'no-obj-calls': (variables, module) => noObjCalls(variables, new Map(configuredGlobals(module).map(variable => [variable.name, variable]))),
};

/**
 * The rules of the reachability pass (scope/flow.js), which reports with its own messages. It runs
 * only when one of them is asked for.
 */
export const FLOW_RULES = { 'array-callback-return': true, 'no-fallthrough': true, 'no-unreachable': true };

/**
 * Rules built and measured but not owned: run only when --rules names them, so the distribution
 * keeps them in ESLint until the maintainer decides (ADR 0026; STATUS decision 4). The syntax and
 * text rules (scope/syntax.js, STATUS decision 13) read the tree and TypeScript's scanner, not the
 * scope model.
 */
export const CANDIDATES = new Set(['no-import-assign', 'no-obj-calls', 'no-unmodified-loop-condition', 'no-unused-vars', ...Object.keys(FLOW_RULES), ...SYNTAX_RULES]);

/** Every rule the owner has, owned or not. */
export const ALL = [...new Set([...Object.keys(RULES), ...Object.keys(NODE_RULES), ...Object.keys(FLOW_RULES), ...SYNTAX_RULES])];

/** The rules run when --rules is not given: the owned ones. */
export const OWNED = ALL.filter(rule => !CANDIDATES.has(rule));

/** The file kinds the owner reads: the measured ones (ADR 0016). tools/ledger.js checks the list. */
export const KINDS = ['.js', '.cjs', '.mjs'];

/**
 * @param {string[]} files absolute paths; those of other kinds than KINDS are skipped
 * @param {{ commentGlobals?: boolean, readFile?: (file: string) => string, rules?: string[], unchecked?: string[] }} [options]
 *   unchecked: collects the files that could not be checked; without it, such a file throws;
 *   commentGlobals: read `global` comments as ESLint does (off by default, STATUS decision 10)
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
  const syntaxRules = rules.filter(rule => SYNTAX_RULES.includes(rule));
  /** @type {Finding[]} */
  const findings = [];
  for (const file of files) {
    if (!KINDS.includes(path.extname(file))) continue;
    // TypeScript's parser and our model recurse, and overflow the stack on very deep nesting
    // (about 1,000 nested functions) where ESLint does not: such a file is reported as unchecked.
    /** @type {Finding[]} */
    const found = [];
    try {
      const text = readFile(file);
      const source = parse(file, text);
      if (options.commentGlobals) COMMENTS.set(source, commentGlobals(source));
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
          const { character, line } = source.getLineAndCharacterOfPosition(typeof at === 'number' ? at : at.getStart(source));
          found.push({
            column: character + 1, file, line: line + 1, message, rule,
          });
        }
      }
      if (syntaxRules.length) {
        for (const { at, message, rule } of syntaxFindings(source, text.startsWith('\u{FEFF}'), syntaxRules)) {
          const { character, line } = source.getLineAndCharacterOfPosition(at);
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
    // Not push(...found): a spread of some 100,000 findings overflows the stack.
    for (const finding of found) findings.push(finding);
  }
  if (unchecked.length && !options.unchecked) throw new Error(`scope.js could not check ${unchecked.join(', ')} (stack overflow on deep nesting, or a member name TypeScript's parser misreads; ESLint can)`);
  return findings.toSorted((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.column - b.column);
}

// Run as a command, also through a symlink (an installed package can be one).
if (process.argv[1] && realpathSync(path.resolve(process.argv[1])) === fileURLToPath(import.meta.url)) {
  const { positionals, values } = parseArgs({ allowPositionals: true, options: { 'comment-globals': { type: 'boolean' }, rules: { type: 'string' } } });
  /** @type {string[]} */
  const unchecked = [];
  const findings = checkScope(positionals.map(file => path.resolve(file)), { commentGlobals: values['comment-globals'] ?? false, unchecked, ...(values.rules ? { rules: values.rules.split(',').map(rule => rule.trim()) } : {}) });
  for (const { column, file, line, message, rule } of findings) {
    process.stdout.write(`${path.relative(process.cwd(), file)}:${line}:${column}  ${message}  ${rule}\n`);
  }
  for (const file of unchecked) process.stderr.write(`${uncheckedMessage(path.relative(process.cwd(), file), readFileSync(file, 'utf8'), 'could not check')}\n`);
  process.exitCode = unchecked.length > 0 ? 2 : (findings.length > 0 ? 1 : 0);
}
