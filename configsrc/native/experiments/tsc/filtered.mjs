// Spike (D3, "tsc first"): can a filtered TypeScript check own the residual rules that have a tsc
// candidate in the ledger, as neostandard/no-undef.js owns no-undef (ADR 0022)? Each rule is a set
// of diagnostic codes plus, where a code is shared, a test on the node it is reported at. The
// result is scored by tools/owner-evidence.js on every corpus, as the shipped owners are.
//
// The check loads TypeScript's own ES lib (no DOM), unlike no-undef.js, which declares ESLint's
// globals as `any`: no-obj-calls needs Math, JSON and the rest typed as not callable.
//
//   node native/experiments/tsc/filtered.mjs [--rules no-obj-calls,...] [--out file]
//
// Not shipped. Results go in experiments/tsc/README.md.

import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import ts from 'typescript';

import { GLOBALS_FILE, OPTIONS as OWNER_OPTIONS } from '../../neostandard/tsc.js';
import { measureOwner } from '../../tools/owner-evidence.js';
import { hasFallthroughComment } from '../flow/reach.mjs';

const KINDS = new Set(['.js', '.cjs', '.mjs']);

/**
 * @param {ts.Node} node
 * @param {(node: ts.Node) => boolean} test
 * @returns {boolean}
 */
const hasAncestor = (node, test) => {
  for (let current = node.parent; current; current = current.parent) if (test(current)) return true;
  return false;
};

/**
 * ESLint reports a duplicated parameter once per name, at the function; TypeScript reports every
 * declaration. This places the finding where ESLint does (the opening parenthesis of the
 * parameters), and names it so it counts once.
 *
 * @param {ts.Node} node the parameter's identifier
 * @param {ts.SourceFile} source
 * @returns {{ at: number, once: string }|undefined}
 */
const atFunction = (node, source) => {
  const fn = node.parent?.parent;
  if (!fn || !ts.isFunctionLike(fn)) return;
  // TS2300 also lands on a parameter that a function declaration in the body redeclares.
  const name = node.getText(source);
  if (fn.parameters.filter(parameter => ts.isIdentifier(parameter.name) && parameter.name.text === name).length < 2) return;
  // ESLint's location: the parameter list's opening parenthesis.
  const paren = fn.getChildren(source).find(child => child.kind === ts.SyntaxKind.OpenParenToken);
  return { at: (paren ?? fn).getStart(source), once: `${fn.pos}:${node.getText(source)}` };
};

/**
 * ESLint reports a fall-through at the next case, unless a fall-through comment precedes it;
 * TypeScript at the case that falls.
 *
 * @param {ts.Node} node
 * @param {ts.SourceFile} source
 * @returns {{ at: number, once: string }|undefined}
 */
const atNextCase = (node, source) => {
  /** @type {ts.Node|undefined} */
  let clause = node;
  while (clause && !ts.isCaseOrDefaultClause(clause)) clause = clause.parent;
  if (!clause || !ts.isCaseOrDefaultClause(clause)) return;
  const clauses = clause.parent.clauses;
  const next = clauses[clauses.indexOf(clause) + 1];
  if (!next || hasFallthroughComment(source, clause, next)) return;
  return { at: next.getStart(source), once: String(next.pos) };
};

/** @typedef {{ at: number, once: string|undefined }} Placed */

/**
 * ESLint's variable scope: the nearest function, class field initializer or static block, or the
 * file.
 *
 * @param {ts.Node} node
 * @returns {ts.Node}
 */
const variableScopeOf = node => {
  for (let current = node.parent; current; current = current.parent) {
    if (ts.isFunctionLike(current) || ts.isClassStaticBlockDeclaration(current) || ts.isSourceFile(current)) return current;
    if (ts.isPropertyDeclaration(current) && current.initializer && node.pos >= current.initializer.pos) return current;
  }
  return node.getSourceFile();
};

/**
 * @param {ts.Node} node
 * @returns {boolean} whether it is an object or array literal, which in a destructuring assignment is a pattern
 */
const isPatternLiteral = node => ts.isObjectLiteralExpression(node) || ts.isArrayLiteralExpression(node);

/**
 * Whether an identifier is written there: ESLint's `isWrite()` for its reference.
 *
 * @param {ts.Identifier} id
 * @returns {boolean}
 */
const isWrite = id => {
  /** @type {ts.Node} */
  let node = id;
  // Out through a destructuring pattern, to the declaration or assignment that holds it.
  for (;;) {
    const parent = node.parent;
    if (ts.isBindingElement(parent) && parent.propertyName === node) return false;
    const isDefault = ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken && isPatternLiteral(parent.parent);
    // A default value inside a destructuring assignment: `[a = 1] = x` reads nothing of `a`.
    if (isDefault && parent.right === node) return false;
    const passesThrough = ts.isParenthesizedExpression(parent) ||
      (ts.isBindingElement(parent) && parent.name === node) ||
      ts.isObjectBindingPattern(parent) || ts.isArrayBindingPattern(parent) ||
      (ts.isShorthandPropertyAssignment(parent) && parent.name === node) ||
      (ts.isPropertyAssignment(parent) && parent.initializer === node) ||
      ts.isSpreadAssignment(parent) || ts.isSpreadElement(parent) ||
      isPatternLiteral(parent) ||
      (isDefault && parent.left === node && node !== id);
    if (!passesThrough) break;
    node = parent;
  }
  const parent = node.parent;
  if (ts.isVariableDeclaration(parent) && parent.name === node) {
    return parent.initializer !== undefined || ts.isForInStatement(parent.parent.parent) || ts.isForOfStatement(parent.parent.parent);
  }
  if (ts.isBinaryExpression(parent) && parent.left === node) return parent.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && parent.operatorToken.kind <= ts.SyntaxKind.LastAssignment;
  if ((ts.isPrefixUnaryExpression(parent) || ts.isPostfixUnaryExpression(parent)) && (parent.operator === ts.SyntaxKind.PlusPlusToken || parent.operator === ts.SyntaxKind.MinusMinusToken)) return true;
  if ((ts.isForInStatement(parent) || ts.isForOfStatement(parent)) && parent.initializer === node) return true;
  return false;
};

/** @type {WeakMap<ts.SourceFile, Map<ts.Symbol, ts.Identifier[]>>} */
const identifiersBySymbol = new WeakMap();

/**
 * @param {ts.SourceFile} source
 * @param {ts.TypeChecker} checker
 * @returns {Map<ts.Symbol, ts.Identifier[]>} every identifier in the file, by the symbol it names
 */
const symbolsOf = (source, checker) => {
  let map = identifiersBySymbol.get(source);
  if (map) return map;
  map = new Map();
  /** @param {ts.Node} node */
  const visit = node => {
    if (ts.isIdentifier(node)) {
      const parent = node.parent;
      let symbol = checker.getSymbolAtLocation(node);
      if (ts.isShorthandPropertyAssignment(parent) && parent.name === node) symbol = checker.getShorthandAssignmentValueSymbol(parent);
      // `export { a }` and `export { a as b }` name the local binding, not the export.
      if (ts.isExportSpecifier(parent) && (parent.propertyName ?? parent.name) === node && !parent.parent.parent.moduleSpecifier) symbol = checker.getExportSpecifierLocalTargetSymbol(parent);
      if (symbol) map?.set(symbol, [...(map.get(symbol) ?? []), node]);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  identifiersBySymbol.set(source, map);
  return map;
};

/**
 * The names a TypeScript unused-binding diagnostic covers: one for TS6133 and TS6196, every name
 * of the list for TS6192, TS6198 and TS6199.
 *
 * @param {ts.Node} node
 * @param {ts.Diagnostic} diagnostic
 * @returns {ts.Identifier[]}
 */
const unusedNamesAt = (node, diagnostic) => {
  const { code } = diagnostic;
  if (code === 6133 || code === 6196) {
    // `this.x = 1` in a JS file declares a property for TypeScript; it is not a variable.
    // Class members are not variables: ESLint's rule never reports them. TypeScript reports a member
    // tagged `@private` in JSDoc even where another file calls it.
    if (ts.isIdentifier(node)) return ts.isPropertyAccessExpression(node.parent) || ts.isClassElement(node.parent) ? [] : [node];
    // On a single-name import or destructuring, the diagnostic spans the whole declaration or
    // pattern; the message names the binding.
    const name = /'([^']+)'/u.exec(ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'))?.[1];
    /** @type {ts.Identifier|undefined} */
    let found;
    /** @param {ts.Node} child */
    const find = child => {
      if (found) return;
      if (ts.isIdentifier(child) && child.text === name && ts.getNameOfDeclaration(/** @type {ts.Declaration} */ (child.parent)) === child) found = child;
      else ts.forEachChild(child, find);
    };
    // Inside JSDoc the node found is the whole file, where the name could be any binding.
    if (ts.isSourceFile(node)) return [];
    find(node);
    return found ? [found] : [];
  }
  /** @type {ts.Identifier[]} */
  const names = [];
  /** @type {ts.Node} */
  let list = node;
  /** @type {Record<number, (n: ts.Node) => boolean>} */
  const LISTS = {
    '6192': n => ts.isImportDeclaration(n) || ts.isJSDocImportTag(n),
    '6198': n => ts.isObjectBindingPattern(n) || ts.isArrayBindingPattern(n),
    '6199': n => ts.isVariableDeclarationList(n),
  };
  const isList = LISTS[code] ?? (() => false);
  while (list.parent && !isList(list)) list = list.parent;
  if (!isList(list)) return [];
  /** @param {ts.Node} child */
  const collect = child => {
    const owner = child.parent;
    const declares = ts.isBindingElement(owner) || ts.isVariableDeclaration(owner) || ts.isImportClause(owner) || ts.isImportSpecifier(owner) || ts.isNamespaceImport(owner);
    if (ts.isIdentifier(child) && declares && owner.name === child) names.push(child);
    if (!ts.isExpression(child) || ts.isIdentifier(child)) ts.forEachChild(child, collect);
  };
  ts.forEachChild(list, collect);
  return names;
};

/**
 * ESLint's isForInOfRef: a for-in or for-of target whose loop body starts with `return` counts as
 * used.
 *
 * @param {ts.Identifier} id
 * @returns {boolean}
 */
const isForInOfReturn = id => {
  /** @type {ts.Node} */
  let target = id.parent;
  while (ts.isParenthesizedExpression(target)) target = target.parent;
  if (ts.isVariableDeclaration(target) && target.name === id) target = target.parent.parent;
  if (!ts.isForInStatement(target) && !ts.isForOfStatement(target)) return false;
  const body = ts.isBlock(target.statement) ? target.statement.statements[0] : target.statement;
  return body !== undefined && ts.isReturnStatement(body);
};

/**
 * ESLint's hasRestSibling: a property of an object pattern whose last element is a rest element.
 *
 * @param {ts.Identifier} id
 * @returns {boolean}
 */
const hasRestSibling = id => {
  const parent = id.parent;
  // ESLint tests a Property, so the rest element itself is not exempt.
  if (ts.isBindingElement(parent) && parent.name === id && !parent.dotDotDotToken && ts.isObjectBindingPattern(parent.parent)) {
    return parent.parent.elements.at(-1)?.dotDotDotToken !== undefined;
  }
  if ((ts.isShorthandPropertyAssignment(parent) && parent.name === id) || (ts.isPropertyAssignment(parent) && parent.initializer === id)) {
    const last = parent.parent.properties.at(-1);
    return last !== undefined && ts.isSpreadAssignment(last);
  }
  return false;
};

/**
 * Whether an identifier is read there: not a declaration's name and not only written.
 *
 * @param {ts.Identifier} id
 * @returns {boolean}
 */
const isRead = id => {
  const parent = id.parent;
  // A declaration's own name is not a read; an export specifier's is (it exports the binding).
  const declaresHere = ts.getNameOfDeclaration(/** @type {ts.Declaration} */ (parent)) === id && !ts.isShorthandPropertyAssignment(parent) && !ts.isPropertyAssignment(parent) && !ts.isExportSpecifier(parent);
  // Compound assignments and updates also read; ESLint does not count a read for itself, nor does
  // this spike (TypeScript does, which is a documented difference).
  return !declaresHere && !isWrite(id);
};

/**
 * no-unused-vars, for what TypeScript exempts and neostandard does not: a destructured name that
 * starts with `_`.
 *
 * @param {ts.SourceFile} source
 * @param {ts.TypeChecker} checker
 * @returns {Placed[]}
 */
const underscoreUnused = (source, checker) => {
  /** @type {Placed[]} */
  const placed = [];
  /** @param {ts.Node} node */
  const visit = node => {
    // Not anchored on a TypeScript diagnostic, so ESLint's exemptions apply here: parameters
    // (`args: 'none'`), catch bindings (`caughtErrors: 'none'`) and exported declarations.
    const root = ts.isBindingElement(node) ? ts.walkUpBindingElementsAndPatterns(node) : undefined;
    const exempt = !root || ts.isParameter(root) || ts.isCatchClause(root.parent) ||
      (ts.isVariableDeclaration(root) && ts.isVariableStatement(root.parent.parent) && root.parent.parent.modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.ExportKeyword));
    if (ts.isBindingElement(node) && !exempt && ts.isIdentifier(node.name) && node.name.text.startsWith('_')) {
      const symbol = checker.getSymbolAtLocation(node.name);
      const identifiers = symbol ? symbolsOf(source, checker).get(symbol) ?? [] : [];
      if (symbol && identifiers.every(id => !isRead(id))) {
        const at = atLastWrite(node.name, source, checker);
        if (at) placed.push(at);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return placed;
};

/**
 * no-unused-vars: ESLint reports a variable at its last write in the variable's own function scope,
 * or else at its first declaration.
 *
 * @param {ts.Identifier} name
 * @param {ts.SourceFile} source
 * @param {ts.TypeChecker} checker
 * @returns {Placed|undefined}
 */
const atLastWrite = (name, source, checker) => {
  const symbol = checker.getSymbolAtLocation(name);
  if (!symbol) return { at: name.getStart(source), once: String(name.pos) };
  const identifiers = symbolsOf(source, checker).get(symbol) ?? [name];
  if (identifiers.some(id => isForInOfReturn(id) || hasRestSibling(id))) return;
  // A local `require` that TypeScript reads as the module loader is still called.
  if (name.text === 'require' && /\brequire\s*\(/u.test(source.text.slice(name.end))) return;
  const scope = variableScopeOf(symbol.declarations?.[0] ?? name);
  const writes = identifiers.filter(id => isWrite(id) && variableScopeOf(id) === scope);
  const first = /** @type {ts.Node} */ (symbol.declarations?.[0] && ts.getNameOfDeclaration(symbol.declarations[0])) ?? name;
  const at = writes.length ? writes.at(-1) : first;
  return { at: /** @type {ts.Node} */ (at).getStart(source), once: `symbol:${first.pos}` };
};

/** @type {Record<string, { codes: number[], where?: (node: ts.Node) => boolean, place?: (node: ts.Node, source: ts.SourceFile, checker: ts.TypeChecker, diagnostic: ts.Diagnostic) => Placed|Placed[]|undefined, extra?: (source: ts.SourceFile, checker: ts.TypeChecker) => Placed[] }>} */
const RULES = {
  // (each rule may also add findings of its own per file: `extra`)
  // For comparison with the scope owner, which owns these now (ADR 0024).
  'no-class-assign': { codes: [2629] },
  'no-const-assign': { codes: [2588] },
  'no-func-assign': { codes: [2630] },
  // The residual rules with a tsc candidate.
  'no-dupe-args': { codes: [2300], place: atFunction, where: node => node.parent !== undefined && ts.isParameter(node.parent) },
  'no-dupe-class-members': { codes: [2300, 2393], where: node => hasAncestor(node, ts.isClassLike) && (node.parent === undefined || !ts.isParameter(node.parent)) },
  'no-import-assign': { codes: [2632, 2540] },
  'no-obj-calls': { codes: [2349, 2351] },
  'no-this-before-super': { codes: [17009, 17011] },
  // Control flow (D3): measured before any model of our own is written.
  'constructor-super': { codes: [2377, 2335, 17005] },
  'no-fallthrough': { codes: [7029], place: atNextCase },
  'no-unreachable': { codes: [7027] },
  // neostandard: args 'none', caughtErrors 'none', ignoreRestSiblings, vars 'all'. TypeScript's
  // noUnusedLocals reports neither parameters (noUnusedParameters is off) nor catch bindings.
  'no-unused-vars': {
    codes: [6133, 6196, 6192, 6198, 6199],
    extra: underscoreUnused,
    place: (node, source, checker, diagnostic) => unusedNamesAt(node, diagnostic).flatMap(name => atLastWrite(name, source, checker) ?? []),
  },
};

const { values } = parseArgs({ options: { owner: { type: 'boolean' }, out: { type: 'string' }, rules: { type: 'string' } } });

/** @type {ts.CompilerOptions} the spike's: TypeScript's ES lib */
const SPIKE_OPTIONS = {
  allowJs: true,
  checkJs: true,
  lib: ['lib.es2023.d.ts'],
  module: ts.ModuleKind.Preserve,
  moduleDetection: ts.ModuleDetectionKind.Force,
  allowUnreachableCode: false,
  noEmit: true,
  noFallthroughCasesInSwitch: true,
  noUnusedLocals: true,
  noResolve: true,
  target: ts.ScriptTarget.ESNext,
  types: [],
};

/**
 * @param {ts.SourceFile} source
 * @param {number} position
 * @returns {ts.Node}
 */
const nodeAt = (source, position) => {
  /** @type {ts.Node} */
  let found = source;
  /** @param {ts.Node} node */
  const visit = node => {
    if (position >= node.getStart(source) && position < node.getEnd()) {
      found = node;
      ts.forEachChild(node, visit);
    }
  };
  ts.forEachChild(source, visit);
  return found;
};

/**
 * @param {string[]} rules
 * @returns {(files: string[]) => Array<{ file: string, line: number, rule: string }>}
 */
// --owner: the shipped owner's program instead (noLib, with its globals file), to see whether a
// candidate holds there, where it would ship. The rules' own options are added.
const OPTIONS = values.owner
  ? { ...OWNER_OPTIONS, allowUnreachableCode: false, noFallthroughCasesInSwitch: true, noUnusedLocals: true }
  : SPIKE_OPTIONS;
const ROOTS = values.owner ? [GLOBALS_FILE] : [];

// As the shipped owner (neostandard/tsc.js) does: TypeScript's own comments opt code out of type
// checking, not out of linting, so they are neutralized, with the same length.
const host = ts.createCompilerHost(OPTIONS);
const readSource = host.getSourceFile.bind(host);
host.getSourceFile = (fileName, languageVersion, onError, shouldCreate) => {
  if (!KINDS.has(path.extname(fileName))) return readSource(fileName, languageVersion, onError, shouldCreate);
  const text = ts.sys.readFile(fileName);
  return text === undefined ? undefined : ts.createSourceFile(fileName, text.replaceAll(/@ts-(?=ignore|nocheck|expect-error|check)/gu, '@xx-'), languageVersion, true);
};

const checker = rules => given => {
  const files = given.filter(file => KINDS.has(path.extname(file)));
  /** @type {Array<{ file: string, line: number, rule: string }>} */
  const findings = [];
  for (let index = 0; index < files.length; index += 400) {
    const chunk = files.slice(index, index + 400);
    const program = ts.createProgram([...chunk, ...ROOTS], OPTIONS, host);
    for (const file of chunk) {
      const source = program.getSourceFile(file);
      if (!source) continue;
      /** @type {Set<string>} */
      const once = new Set();
      const typeChecker = program.getTypeChecker();
      /**
       * @param {string} rule
       * @param {Placed[]} placed
       */
      const report = (rule, placed) => {
        for (const { at, once: key } of placed) {
          if (key !== undefined) {
            if (once.has(`${rule}:${key}`)) continue;
            once.add(`${rule}:${key}`);
          }
          findings.push({ file, line: source.getLineAndCharacterOfPosition(at).line + 1, rule });
        }
      };
      for (const diagnostic of [...program.getSyntacticDiagnostics(source), ...program.getSemanticDiagnostics(source)]) {
        if (diagnostic.start === undefined) continue;
        for (const rule of rules) {
          const { codes, place, where } = RULES[rule] ?? { codes: [] };
          if (!codes.includes(diagnostic.code)) continue;
          const node = nodeAt(source, diagnostic.start);
          if (where && !where(node)) continue;
          const placed = place ? place(node, source, typeChecker, diagnostic) : { at: diagnostic.start, once: undefined };
          report(rule, [placed ?? []].flat());
        }
      }
      for (const rule of rules) {
        const extra = RULES[rule]?.extra;
        if (extra) report(rule, extra(source, typeChecker));
      }
    }
  }
  return findings;
};

const rules = values.rules ? values.rules.split(',') : Object.keys(RULES);
const started = performance.now();
const fixtures = ['fixtures/dupe-args.cjs', 'fixtures/unused-vars.js'].map(file => fileURLToPath(new URL(file, import.meta.url)));
const result = await measureOwner({ check: checker(rules), fixtures, name: 'tsc-filtered', rules });
if (values.out) await writeFile(path.resolve(values.out), `${JSON.stringify({ result, typescript: ts.version }, undefined, 2)}\n`);
for (const [rule, { corpora }] of Object.entries(result)) {
  process.stdout.write(`${rule}\n`);
  for (const { agree, corpus, eslint, extra, missed } of corpora) {
    process.stdout.write(`  ${corpus.name}: ESLint ${eslint}, agree ${agree}, missed ${missed.length}, extra ${extra.length}\n`);
    for (const { at } of [...missed.slice(0, Number(process.env.SHOW ?? 4)).map(m => ({ at: `missed ${m.at}` })), ...extra.slice(0, Number(process.env.SHOW ?? 4)).map(e => ({ at: `extra ${e.at}` }))]) process.stdout.write(`    ${at}\n`);
  }
}
process.stdout.write(`(${Math.round((performance.now() - started) / 1000)} s)\n`);
