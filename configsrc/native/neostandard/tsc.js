// Written by hand, not generated: neostandard-native's TypeScript owner, of `no-undef` (ADR 0022)
// and `no-undef`'s program shares `no-this-before-super` (ADR 0025). One program per batch of
// files serves both rules.
//
// `no-this-before-super`: TS17009 (`this`) and TS17011 (`super.x`) before `super()`, except in a
// class that extends `null`, `undefined` or a `void` expression, which ESLint does not take as
// derived (its isNullOrUndefined). No lib is needed for these diagnostics.
//
// `no-undef`: the TypeScript checker, filtered to what ESLint's `no-undef` means under neostandard:
//
// - Names: only "cannot find name" diagnostics (and their variants), reported at an identifier.
// - Globals: exactly ESLint's, from globals.d.ts beside this file, which
//   tools/tsc-owner-evidence.js generates from ESLint's builtins for neostandard's ecmaVersion plus
//   neostandard's `globals`. No TypeScript lib and no @types are loaded (`noLib`, `types: []`),
//   so nothing else is declared.
// - Files: each file is its own module (`moduleDetection: force`), as ESLint lints files one at a
//   time; one script's top-level `var` does not declare a name in another.
// - JSDoc: names inside JSDoc comments are not checked; ESLint's rule never reads them.
// - typeof: the operand of `typeof`, parenthesized or not, is not checked (neostandard sets
//   `typeof: false`).
// - Expandos: in JavaScript, tsc takes `self.x = …` as declaring `self` when nothing else does,
//   recording the identifier itself as the declaration. Such a name is reported, with code 0.
//
// - Comments: `global` comments are read only with --comment-globals (comment-globals.js; off by
//   default, STATUS decision 10). Then a name they declare is not reported, and a name they turn
//   `off` is reported wherever the file does not declare it (found with scope/model.js), as ESLint
//   does.
// - Kinds: only .js, .cjs and .mjs files are read (ADR 0016); ESLint keeps both rules for the rest.
// - Candidates: no-dupe-args (TS2300 on a parameter) is built and measured, but runs only when
//   --rules names it, until the maintainer decides (STATUS decision 5).
//
// Documented differences are in LEDGER.md and native/experiments/tsc/README.md.
//
//   node tsc.js [--rules no-undef] [--comment-globals] <file>...
//     prints file:line:column  message  rule, and exits 1 on any finding, 2 on a file it could
//     not check (stack overflow on very deep nesting)

import { readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import ts from 'typescript';

import { commentGlobals } from './comment-globals.js';
import { analyze } from './scope/model.js';
import { hasMisreadMember, uncheckedMessage } from './misread.js';

export const GLOBALS_FILE = fileURLToPath(new URL('globals.d.ts', import.meta.url));

/**
 * Every diagnostic that says a name does not resolve to a value: "Cannot find name" and its
 * variants, a type used as a value, and 18004 for a shorthand property. Namespace lookups (TS2503,
 * TS2833) are left out: they are type positions. tools/distribution-check.js fails when the
 * installed TypeScript has a variant this list lacks.
 */
export const CODES = new Set([2304, 2311, 2552, 2580, 2581, 2582, 2583, 2584, 2585, 2591, 2592, 2593, 2662, 2663, 2690, 2693, 2867, 2868, 18004]);

/** @type {ts.CompilerOptions} */
export const OPTIONS = {
  allowJs: true,
  checkJs: true,
  module: ts.ModuleKind.Preserve,
  moduleDetection: ts.ModuleDetectionKind.Force,
  noEmit: true,
  noLib: true,
  noResolve: true,
  target: ts.ScriptTarget.ESNext,
  types: [],
};

/**
 * @typedef Finding
 * @property {string} file
 * @property {number} line 1-based
 * @property {number} column 1-based
 * @property {string} name the identifier, or `this` or `super`
 * @property {number} code the TypeScript diagnostic code
 * @property {string} rule
 */

/** The rules, with ESLint's message for each finding. */
export const RULES = {
  'no-dupe-args': { message: (/** @type {string} */ name) => `Duplicate param '${name}'.` },
  'no-this-before-super': { message: (/** @type {string} */ name) => `'${name}' is not allowed before 'super()'.` },
  'no-undef': { message: (/** @type {string} */ name) => `'${name}' is not defined.` },
};

/**
 * Rules built and measured but not owned: run only when --rules names them, so the distribution
 * keeps them in ESLint until the maintainer decides (ADR 0026; STATUS decision 5).
 */
export const CANDIDATES = new Set(['no-dupe-args']);

/** The rules run when --rules is not given: the owned ones. */
export const OWNED = Object.keys(RULES).filter(rule => !CANDIDATES.has(rule));

/**
 * no-dupe-args from TS2300 (duplicate identifier) on a parameter: ESLint reports each duplicated
 * name once per function, at the parameter list's opening parenthesis. TS2300 also lands on a
 * parameter that a declaration in the body redeclares, which is not a duplicate parameter.
 *
 * @param {ts.SourceFile} source
 * @param {ts.Identifier} identifier
 * @returns {{ at: number, key: string }|undefined}
 */
function duplicateParameter (source, identifier) {
  const parameter = identifier.parent;
  if (!parameter || !ts.isParameter(parameter) || parameter.name !== identifier) return undefined;
  const fn = parameter.parent;
  if (!ts.isFunctionLike(fn)) return undefined;
  if (fn.parameters.filter(other => ts.isIdentifier(other.name) && other.name.text === identifier.text).length < 2) return undefined;
  const paren = fn.getChildren(source).find(child => child.kind === ts.SyntaxKind.OpenParenToken);
  return { at: (paren ?? fn).getStart(source), key: `${fn.pos}:${identifier.text}` };
}

/** TS17009 `this` and TS17011 `super` property access, before `super()`. */
const BEFORE_SUPER = new Set([17_009, 17_011]);

/**
 * Whether ESLint takes the class around a position as not derived: it extends `null`, `undefined`
 * or a `void` expression (through parentheses, which ESTree does not keep).
 *
 * @param {ts.SourceFile} source
 * @param {number} position
 * @returns {boolean}
 */
function extendsNothing (source, position) {
  /** @type {ts.Node|undefined} */
  let node = innermostAt(source, position);
  while (node && !ts.isClassLike(node)) node = node.parent;
  const heritage = node?.heritageClauses?.find(clause => clause.token === ts.SyntaxKind.ExtendsKeyword)?.types[0]?.expression;
  if (!heritage) return false;
  /** @type {ts.Expression} */
  let expression = heritage;
  while (ts.isParenthesizedExpression(expression)) expression = expression.expression;
  return expression.kind === ts.SyntaxKind.NullKeyword || (ts.isIdentifier(expression) && expression.text === 'undefined') || ts.isVoidExpression(expression);
}

/**
 * @param {ts.SourceFile} source
 * @param {number} position
 * @returns {ts.Node} the innermost node that contains position
 */
function innermostAt (source, position) {
  /** @type {ts.Node} */
  let found = source;
  const visit = (/** @type {ts.Node} */ node) => {
    if (position < node.getStart(source) || position >= node.getEnd()) return;
    found = node;
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(source, visit);
  return found;
}

/**
 * @param {ts.SourceFile} source
 * @returns {Array<[number, number]>} the [start, end) of every JSDoc comment
 */
function jsDocRanges (source) {
  /** @type {Array<[number, number]>} */
  const ranges = [];
  const visit = (/** @type {ts.Node} */ node) => {
    const docs = /** @type {{ jsDoc?: ts.JSDoc[] }} */ (/** @type {unknown} */ (node)).jsDoc;
    for (const doc of docs ?? []) ranges.push([doc.pos, doc.end]);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return ranges;
}

/**
 * Every identifier of a file by its start, built once per file: looking each diagnostic's
 * identifier up from the root instead cost time in proportion to diagnostics times statements
 * (11.6 s on 10,000 statements with 20,000 undefined names; tools/stress.js).
 *
 * @param {ts.SourceFile} source
 * @returns {Map<number, ts.Identifier>}
 */
function identifiersByStart (source) {
  /** @type {Map<number, ts.Identifier>} */
  const byStart = new Map();
  const visit = (/** @type {ts.Node} */ node) => {
    if (ts.isIdentifier(node)) byStart.set(node.getStart(source), node);
    else ts.forEachChild(node, visit);
  };
  visit(source);
  return byStart;
}

/**
 * Whether the identifier is the operand of `typeof`, through any parentheses: ESTree has no node
 * for parentheses, so ESLint exempts `typeof (x)` too.
 *
 * @param {ts.Identifier} identifier
 * @returns {boolean}
 */
function isTypeofOperand (identifier) {
  /** @type {ts.Node} */
  let node = identifier;
  while (node.parent && ts.isParenthesizedExpression(node.parent)) node = node.parent;
  return Boolean(node.parent && ts.isTypeOfExpression(node.parent));
}

/**
 * The declaration kinds of JavaScript expando assignments: `name.x = …` (the identifier),
 * `globalThis.name = …` and `globalThis['name'] = …` (the property access), a top-level
 * `this.name = …` (the assignment) and `Object.defineProperty(globalThis, 'name', …)` (the call).
 */
const EXPANDO_KINDS = new Set([
  ts.SyntaxKind.BinaryExpression,
  ts.SyntaxKind.CallExpression,
  ts.SyntaxKind.ElementAccessExpression,
  ts.SyntaxKind.Identifier,
  ts.SyntaxKind.PropertyAccessExpression,
]);

/**
 * Whether an identifier reads a variable, rather than naming a property, a member, a label or an
 * import or export alias: only those are what no-undef judges.
 *
 * @param {ts.Identifier} node
 * @returns {boolean}
 */
function isValueReference (node) {
  const { parent } = node;
  if (!parent) return false;
  if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false;
  if (ts.isQualifiedName(parent) && parent.right === node) return false;
  if ((ts.isBindingElement(parent) || ts.isImportSpecifier(parent) || ts.isExportSpecifier(parent)) && parent.propertyName === node) return false;
  if (ts.isExportSpecifier(parent) || ts.isMetaProperty(parent)) return false;
  if ((ts.isPropertyAssignment(parent) || ts.isPropertyDeclaration(parent) || ts.isMethodDeclaration(parent) || ts.isGetAccessorDeclaration(parent) || ts.isSetAccessorDeclaration(parent)) && parent.name === node) return false;
  if (ts.isLabeledStatement(parent) || ts.isBreakOrContinueStatement(parent)) return false;
  return true;
}

/**
 * Identifiers whose only "declarations" are JavaScript expando assignments, which declare nothing
 * at runtime: `name.x = …` (declared by the identifier `name`) and `globalThis.name = …` (by the
 * property access; tsc makes that a global for every file in the program, whatever
 * moduleDetection says), and likewise a top-level `this.name = …` and
 * `Object.defineProperty(globalThis, 'name', …)`. A shorthand property `{ name }` is judged by
 * its value's symbol.
 *
 * @param {ts.SourceFile} source
 * @param {ts.TypeChecker} checker
 * @param {Set<string>} globals names the globals file declares (tsc binds `module` and `exports`
 *   in CommonJS files the same way)
 * @returns {ts.Identifier[]}
 */
function expandoOnly (source, checker, globals) {
  /** @type {ts.Identifier[]} */
  const found = [];
  const visit = (/** @type {ts.Node} */ node) => {
    if (ts.isIdentifier(node) && !globals.has(node.text) && isValueReference(node)) {
      const symbol = ts.isShorthandPropertyAssignment(node.parent) && node.parent.name === node
        ? checker.getShorthandAssignmentValueSymbol(node.parent)
        : checker.getSymbolAtLocation(node);
      const declarations = symbol?.declarations;
      if (declarations?.length && declarations.every(declaration => EXPANDO_KINDS.has(declaration.kind))) {
        found.push(node);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** The file kinds the checker reads: the measured ones (ADR 0016). tools/ledger.js checks the list. */
export const KINDS = ['.js', '.cjs', '.mjs'];

/**
 * @param {string[]} given absolute paths; those of other kinds than KINDS are skipped, as ESLint
 *   keeps the rules for them
 * @param {{ commentGlobals?: boolean, globalsFile?: string, batch?: number, readFile?: (file: string) => string|undefined, rules?: string[], unchecked?: string[] }} [options]
 *   unchecked: collects the files TypeScript could not check; without it, such a file throws;
 *   commentGlobals: read `global` comments as ESLint does (off by default, STATUS decision 10)
 * @returns {Finding[]}
 */
export function checkTsc (given, options = {}) {
  const {
    batch = 400, globalsFile = GLOBALS_FILE, readFile, rules = OWNED,
  } = options;
  /** @type {string[]} the files TypeScript could not check */
  const unchecked = options.unchecked ?? [];
  const unknown = rules.filter(rule => !(rule in RULES));
  if (unknown.length) throw new Error(`tsc.js has no rule ${unknown.join(', ')}; it has ${Object.keys(RULES).join(', ')}`);
  const undef = rules.includes('no-undef');
  const beforeSuper = rules.includes('no-this-before-super');
  const dupeArgs = rules.includes('no-dupe-args');
  const files = given.filter(file => KINDS.includes(path.extname(file)));
  const host = ts.createCompilerHost(OPTIONS);
  if (readFile) {
    const original = host.getSourceFile.bind(host);
    const wanted = new Set(files);
    host.getSourceFile = (fileName, languageVersion, onError, shouldCreate) => {
      if (!wanted.has(path.resolve(fileName))) return original(fileName, languageVersion, onError, shouldCreate);
      const text = readFile(fileName);
      return text === undefined ? undefined : ts.createSourceFile(fileName, text, languageVersion, true);
    };
  }
  /** @type {Finding[]} */
  const findings = [];
  /**
   * @param {ts.Program} program
   * @param {Set<string>} declared
   * @param {string} file
   * @returns {Finding[]} the file's findings, kept only if the whole file was checked
   */
  const checkFile = (program, declared, file) => {
    /** @type {Finding[]} */
    const found = [];
    const source = program.getSourceFile(file);
    if (!source) return found;
    /** @type {Array<[number, number]>|undefined} */
    let docs;
    /** @type {Map<number, ts.Identifier>|undefined} */
    let identifiers;
    /** @type {Set<string>} each duplicated parameter name once per function */
    const duplicates = new Set();
    const comments = options.commentGlobals ? commentGlobals(source) : undefined;
    /** the names `global` comments declare, which ESLint's no-undef accepts */
    const commented = (/** @type {string} */ name) => {
      const comment = comments?.get(name);
      return comment !== undefined && comment.value !== 'off';
    };
    for (const diagnostic of program.getSemanticDiagnostics(source)) {
      if (diagnostic.start === undefined) continue;
      if (dupeArgs && diagnostic.code === 2300) {
        identifiers ??= identifiersByStart(source);
        const identifier = identifiers.get(diagnostic.start);
        const duplicate = identifier && duplicateParameter(source, identifier);
        if (identifier && duplicate && !duplicates.has(duplicate.key)) {
          duplicates.add(duplicate.key);
          const { character, line } = source.getLineAndCharacterOfPosition(duplicate.at);
          found.push({
            code: diagnostic.code, column: character + 1, file, line: line + 1, name: identifier.text, rule: 'no-dupe-args',
          });
        }
      }
      if (beforeSuper && BEFORE_SUPER.has(diagnostic.code) && !extendsNothing(source, diagnostic.start)) {
        const { character, line } = source.getLineAndCharacterOfPosition(diagnostic.start);
        found.push({
          code: diagnostic.code, column: character + 1, file, line: line + 1, name: diagnostic.code === 17_009 ? 'this' : 'super', rule: 'no-this-before-super',
        });
      }
      if (!undef || !CODES.has(diagnostic.code)) continue;
      const start = diagnostic.start;
      docs ??= jsDocRanges(source);
      if (docs.some(([from, to]) => start >= from && start < to)) continue;
      identifiers ??= identifiersByStart(source);
      const identifier = identifiers.get(start);
      if (!identifier) continue;
      if (isTypeofOperand(identifier) || commented(identifier.text)) continue;
      const { character, line } = source.getLineAndCharacterOfPosition(start);
      found.push({
        code: diagnostic.code, column: character + 1, file, line: line + 1, name: identifier.text, rule: 'no-undef',
      });
    }
    if (!undef) return found;
    const off = new Set([...comments ?? []].filter(([, { value }]) => value === 'off').map(([name]) => name));
    if (off.size) {
      const reported = new Set(found.filter(finding => finding.rule === 'no-undef').map(finding => `${finding.line}:${finding.column}`));
      for (const { identifier } of analyze(source).module.through) {
        if (!off.has(identifier.text) || isTypeofOperand(identifier)) continue;
        const { character, line } = source.getLineAndCharacterOfPosition(identifier.getStart(source));
        if (reported.has(`${line + 1}:${character + 1}`)) continue;
        found.push({
          code: 0, column: character + 1, file, line: line + 1, name: identifier.text, rule: 'no-undef',
        });
      }
    }
    for (const identifier of expandoOnly(source, program.getTypeChecker(), declared)) {
      if (isTypeofOperand(identifier) || commented(identifier.text)) continue;
      const { character, line } = source.getLineAndCharacterOfPosition(identifier.getStart(source));
      found.push({
        code: 0, column: character + 1, file, line: line + 1, name: identifier.text, rule: 'no-undef',
      });
    }
    return found;
  };

  // A program per batch. TypeScript's parser and checker recurse, and overflow the stack on very
  // deep nesting (about 1,000 nested functions) where ESLint does not: such a file is reported as
  // unchecked. When building the program overflows, its files are tried one at a time; when
  // checking a file does, the rest of the batch goes on in a new program, as the overflow can
  // leave the checker in any state.
  /** @param {string[]} list */
  const runBatch = list => {
    /** @type {ts.Program} */
    let program;
    try {
      program = ts.createProgram([...list, globalsFile], OPTIONS, host);
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      if (list.length === 1) unchecked.push(...list);
      else for (const file of list) runBatch([file]);
      return;
    }
    const declared = new Set(program.getSourceFile(globalsFile)?.statements
      .filter(statement => ts.isVariableStatement(statement))
      .flatMap(statement => statement.declarationList.declarations.map(declaration => (ts.isIdentifier(declaration.name) ? declaration.name.text : ''))));
    for (const [position, file] of list.entries()) {
      const source = program.getSourceFile(file);
      if (source && hasMisreadMember(source)) {
        unchecked.push(file);
        continue;
      }
      try {
        for (const finding of checkFile(program, declared, file)) findings.push(finding);
      } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        unchecked.push(file);
        if (position + 1 < list.length) runBatch(list.slice(position + 1));
        return;
      }
    }
  };
  for (let index = 0; index < files.length; index += batch) runBatch(files.slice(index, index + batch));
  if (unchecked.length && !options.unchecked) throw new Error(`TypeScript could not check ${unchecked.join(', ')} (stack overflow on deep nesting, or a member name TypeScript's parser misreads; ESLint can)`);
  return findings.toSorted((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.column - b.column);
}

// Run as a command, also through a symlink (an installed package can be one).
if (process.argv[1] && realpathSync(path.resolve(process.argv[1])) === fileURLToPath(import.meta.url)) {
  const { positionals, values } = parseArgs({ allowPositionals: true, options: { 'comment-globals': { type: 'boolean' }, rules: { type: 'string' } } });
  /** @type {string[]} */
  const unchecked = [];
  const findings = checkTsc(positionals.map(file => path.resolve(file)), { commentGlobals: values['comment-globals'] ?? false, unchecked, ...(values.rules ? { rules: values.rules.split(',').map(rule => rule.trim()) } : {}) });
  for (const { column, file, line, name, rule } of findings) {
    const { message } = RULES[/** @type {keyof typeof RULES} */ (rule)];
    process.stdout.write(`${path.relative(process.cwd(), file)}:${line}:${column}  ${message(name)}  ${rule}\n`);
  }
  for (const file of unchecked) process.stderr.write(`${uncheckedMessage(path.relative(process.cwd(), file), readFileSync(file, 'utf8'), 'TypeScript could not check')}\n`);
  process.exitCode = unchecked.length > 0 ? 2 : (findings.length > 0 ? 1 : 0);
}
