// Written by hand, not generated: neostandard-native's owner of `no-undef` (ADR 0022).
//
// The TypeScript checker, filtered to what ESLint's `no-undef` means under neostandard:
//
// - Names: only "cannot find name" diagnostics (and their variants), reported at an identifier.
// - Globals: exactly ESLint's, from globals.d.ts beside this file, which
//   tools/no-undef-evidence.js generates from ESLint's builtins for neostandard's ecmaVersion plus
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
// Documented differences are in LEDGER.md and native/experiments/tsc/README.md.
//
//   node no-undef.js <file>...     prints file:line:column and exits 1 on any finding

import { realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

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
 * @property {string} name
 * @property {number} code the TypeScript diagnostic code
 */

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
 * @param {ts.SourceFile} source
 * @param {number} position
 * @returns {ts.Identifier|undefined} the identifier that starts at position
 */
function identifierAt (source, position) {
  /** @type {ts.Identifier|undefined} */
  let found;
  const visit = (/** @type {ts.Node} */ node) => {
    if (found || position < node.getStart(source) || position >= node.getEnd()) return;
    if (ts.isIdentifier(node) && node.getStart(source) === position) {
      found = node;
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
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
 * Identifiers whose only declarations are bare identifiers: in JavaScript, tsc takes an expando
 * assignment (`name.x = …`) to an otherwise undeclared name as declaring it. At runtime it
 * declares nothing.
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
    if (ts.isIdentifier(node) && !globals.has(node.text) && node.parent && !(ts.isPropertyAccessExpression(node.parent) && node.parent.name === node)) {
      const declarations = checker.getSymbolAtLocation(node)?.declarations;
      if (declarations?.length && declarations.every(declaration => ts.isIdentifier(declaration))) {
        found.push(node);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/**
 * @param {string[]} files absolute paths
 * @param {{ globalsFile?: string, batch?: number, readFile?: (file: string) => string|undefined }} [options]
 * @returns {Finding[]}
 */
export function checkNoUndef (files, { batch = 400, globalsFile = GLOBALS_FILE, readFile } = {}) {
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
  for (let index = 0; index < files.length; index += batch) {
    const chunk = files.slice(index, index + batch);
    const program = ts.createProgram([...chunk, globalsFile], OPTIONS, host);
    const declared = new Set(program.getSourceFile(globalsFile)?.statements
      .filter(statement => ts.isVariableStatement(statement))
      .flatMap(statement => statement.declarationList.declarations.map(declaration => (ts.isIdentifier(declaration.name) ? declaration.name.text : ''))));
    for (const file of chunk) {
      const source = program.getSourceFile(file);
      if (!source) continue;
      /** @type {Array<[number, number]>|undefined} */
      let docs;
      for (const diagnostic of program.getSemanticDiagnostics(source)) {
        if (!CODES.has(diagnostic.code) || diagnostic.start === undefined) continue;
        const start = diagnostic.start;
        docs ??= jsDocRanges(source);
        if (docs.some(([from, to]) => start >= from && start < to)) continue;
        const identifier = identifierAt(source, start);
        if (!identifier) continue;
        if (isTypeofOperand(identifier)) continue;
        const { character, line } = source.getLineAndCharacterOfPosition(start);
        findings.push({
          code: diagnostic.code, column: character + 1, file, line: line + 1, name: identifier.text,
        });
      }
      for (const identifier of expandoOnly(source, program.getTypeChecker(), declared)) {
        if (isTypeofOperand(identifier)) continue;
        const { character, line } = source.getLineAndCharacterOfPosition(identifier.getStart(source));
        findings.push({
          code: 0, column: character + 1, file, line: line + 1, name: identifier.text,
        });
      }
    }
  }
  return findings;
}

// Run as a command, also through a symlink (an installed package can be one).
if (process.argv[1] && realpathSync(path.resolve(process.argv[1])) === fileURLToPath(import.meta.url)) {
  const findings = checkNoUndef(process.argv.slice(2).map(file => path.resolve(file)));
  for (const { column, file, line, name } of findings) {
    process.stdout.write(`${path.relative(process.cwd(), file)}:${line}:${column}  '${name}' is not defined  no-undef\n`);
  }
  process.exitCode = findings.length > 0 ? 1 : 0;
}
