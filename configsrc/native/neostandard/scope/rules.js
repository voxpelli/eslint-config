// Rules over the scope model in model.js. Each is ported from the ESLint rule of the same name
// (MIT, Copyright OpenJS Foundation and other contributors; NOTICE.md), with neostandard's
// options; ESLint is not imported. Each returns the identifiers it reports, where ESLint does.

import ts from 'typescript';

import { isAssignment, skipParentheses } from './model.js';

/** @typedef {import('./model.js').Reference} Reference */
/** @typedef {import('./model.js').Scope} Scope */
/** @typedef {import('./model.js').Variable} Variable */

/**
 * The nodes ESLint calls patterns: binding and assignment patterns, their properties, rest
 * elements and defaults. Parentheses are skipped, as ESTree has none.
 *
 * @param {ts.Node} node
 * @returns {boolean}
 */
const isPatternPart = node => ts.isObjectBindingPattern(node) || ts.isArrayBindingPattern(node) || ts.isBindingElement(node) ||
  ts.isArrayLiteralExpression(node) || ts.isObjectLiteralExpression(node) ||
  ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node) || ts.isSpreadAssignment(node) ||
  ts.isSpreadElement(node) || ts.isParenthesizedExpression(node) ||
  (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
    (ts.isArrayLiteralExpression(node.parent) || ts.isPropertyAssignment(node.parent)));

/**
 * @param {ts.Node} node
 * @returns {ts.Node}
 */
const climbPattern = (node) => {
  let current = node.parent;
  while (isPatternPart(current)) current = current.parent;
  return current;
};

/**
 * ESLint's getDestructuringHost: the declarator or assignment a write belongs to.
 *
 * @param {Reference} reference
 * @returns {ts.VariableDeclaration|ts.BinaryExpression|undefined}
 */
const destructuringHost = (reference) => {
  if (!reference.write) return;
  const node = climbPattern(reference.identifier);
  return ts.isVariableDeclaration(node) || isAssignment(node) ? node : undefined;
};

/**
 * @param {ts.Node} node
 * @returns {boolean}
 */
const hasMemberAssignment = (node) => {
  const target = skipParentheses(node);
  if (ts.isObjectLiteralExpression(target)) {
    return target.properties.some((property) => {
      if (ts.isPropertyAssignment(property)) return hasMemberAssignment(property.initializer);
      if (ts.isSpreadAssignment(property)) return hasMemberAssignment(property.expression);
      return false;
    });
  }
  if (ts.isArrayLiteralExpression(target)) return target.elements.some(element => !ts.isSpreadElement(element) && hasMemberAssignment(element));
  if (ts.isBinaryExpression(target) && target.operatorToken.kind === ts.SyntaxKind.EqualsToken) return hasMemberAssignment(target.left);
  return ts.isPropertyAccessExpression(target) || ts.isElementAccessExpression(target);
};

/**
 * @param {Scope} scope
 * @param {string} name
 * @returns {Variable|undefined}
 */
const variableByName = (scope, name) => {
  /** @type {Scope|undefined} */
  let current = scope;
  while (current) {
    const found = current.variables.get(name);
    if (found) return found;
    current = current.parent;
  }
};

/**
 * The names ESLint reads off a pattern's direct parts (`prop.value.name`, `element.name`).
 *
 * @param {ts.Node} left
 * @returns {string[]}
 */
const directNames = (left) => {
  const target = skipParentheses(left);
  if (ts.isObjectLiteralExpression(target)) {
    return target.properties.flatMap((property) => {
      if (ts.isShorthandPropertyAssignment(property)) return [property.name.text];
      if (ts.isPropertyAssignment(property)) {
        const value = skipParentheses(property.initializer);
        return ts.isIdentifier(value) ? [value.text] : [];
      }
      return [];
    });
  }
  if (ts.isArrayLiteralExpression(target)) return target.elements.map(element => skipParentheses(element)).filter(element => ts.isIdentifier(element)).map(element => element.text);
  return [];
};

/**
 * ESLint's canBecomeVariableDeclaration.
 *
 * @param {ts.Identifier} identifier
 * @returns {boolean}
 */
const canBecomeDeclaration = (identifier) => {
  const node = climbPattern(identifier);
  if (ts.isVariableDeclaration(node)) return true;
  if (!isAssignment(node)) return false;
  let statement = node.parent;
  while (ts.isParenthesizedExpression(statement)) statement = statement.parent;
  if (!ts.isExpressionStatement(statement)) return false;
  const host = statement.parent;
  return ts.isSourceFile(host) || ts.isBlock(host) || ts.isCaseClause(host) || ts.isDefaultClause(host);
};

/**
 * Whether a destructuring assignment's pattern writes an outer name or a member, so none of its
 * names may become const. Cached per pattern and scope: each write in a pattern asks, which would
 * make a pattern of n names cost n² (the stress file `destructure-wide.js`).
 *
 * @type {WeakMap<ts.Node, Map<Scope, boolean>>}
 */
const blocksConst = new WeakMap();

/**
 * @param {ts.Node} left
 * @param {Scope} scope
 * @returns {boolean}
 */
const patternBlocksConst = (left, scope) => {
  let byScope = blocksConst.get(left);
  if (!byScope) blocksConst.set(left, byScope = new Map());
  let blocked = byScope.get(scope);
  if (blocked === undefined) {
    const through = new Set(scope.through.map(ref => ref.resolved?.name));
    blocked = directNames(left).some(name => through.has(name) || (variableByName(scope, name)?.defs.some(def => def.kind === 'parameter') ?? false)) || hasMemberAssignment(left);
    byScope.set(scope, blocked);
  }
  return blocked;
};

/**
 * ESLint's getIdentifierIfShouldBeConst.
 *
 * @param {Variable} variable
 * @returns {ts.Identifier|undefined}
 */
const identifierIfShouldBeConst = (variable) => {
  /** @type {Reference|undefined} */
  let writer;
  let readBeforeInit = false;
  for (const reference of variable.references) {
    if (reference.write) {
      if (writer && writer.identifier !== reference.identifier) return;
      const host = destructuringHost(reference);
      if (host && isAssignment(host)) {
        const left = skipParentheses(host.left);
        if ((ts.isObjectLiteralExpression(left) || ts.isArrayLiteralExpression(left)) && patternBlocksConst(left, variable.scope)) return;
      }
      writer = reference;
    } else if (reference.read && !writer) {
      readBeforeInit = true;
    }
  }
  if (!writer || writer.from !== variable.scope || !canBecomeDeclaration(writer.identifier)) return;
  return readBeforeInit ? variable.defs[0]?.name : writer.identifier;
};

/**
 * prefer-const with `{ destructuring: 'all', ignoreReadBeforeAssign: false }`.
 *
 * @param {Variable[]} variables
 * @returns {ts.Identifier[]}
 */
export function preferConst (variables) {
  const lets = variables.filter(variable => variable.defs.some((def) => {
    const list = def.node.parent;
    return def.kind === 'let' && ts.isVariableDeclarationList(list) && !(ts.isForStatement(list.parent) && list.parent.initializer === list);
  }));
  /** @type {Map<ts.Node, Array<ts.Identifier|undefined>>} */
  const groups = new Map();
  for (const variable of lets) {
    const identifier = identifierIfShouldBeConst(variable);
    /** @type {ts.Identifier|undefined} */
    let previous;
    for (const reference of variable.references) {
      if (reference.identifier === previous) continue;
      previous = reference.identifier;
      const host = destructuringHost(reference);
      if (host) groups.set(host, [...(groups.get(host) ?? []), identifier]);
    }
  }
  /** @type {ts.Identifier[]} */
  const reported = [];
  for (const identifiers of groups.values()) {
    if (identifiers.length === 0 || identifiers.includes(undefined)) continue;
    for (const identifier of identifiers) if (identifier) reported.push(identifier);
  }
  return reported;
}

/** The scopes ESLint's no-redeclare visits: not catch, class, class-field or function-name scopes. */
const REDECLARE_SCOPES = new Set(['module', 'function', 'static-block', 'block', 'for', 'switch']);

/**
 * no-redeclare with `{ builtinGlobals: false }`: every declaring identifier of a variable after
 * the first, in the scopes ESLint checks.
 *
 * @param {Variable[]} variables
 * @returns {ts.Identifier[]}
 */
export function noRedeclare (variables) {
  return variables
    .filter(variable => REDECLARE_SCOPES.has(variable.scope.kind) && variable.defs.length > 1)
    .flatMap(variable => variable.defs.slice(1).map(def => def.name));
}

/**
 * @param {ts.Node} node
 * @param {number} location
 * @returns {boolean}
 */
const inRange = (node, location) => node.getStart() <= location && location <= node.end;

/**
 * @param {Scope} scope
 * @returns {boolean}
 */
const isImmediatelyInvoked = (scope) => {
  const { node } = scope;
  if (scope.kind !== 'function' || !(ts.isFunctionExpression(node) || ts.isArrowFunction(node))) return false;
  /** @type {ts.Node} */
  let outer = node;
  while (ts.isParenthesizedExpression(outer.parent)) outer = outer.parent;
  const call = outer.parent;
  if (!ts.isCallExpression(call) || skipParentheses(call.expression) !== node) return false;
  const isAsync = ts.getModifiers(node)?.some(modifier => modifier.kind === ts.SyntaxKind.AsyncKeyword) ?? false;
  return !(ts.isFunctionExpression(node) && node.asteriskToken) && !isAsync;
};

/**
 * @param {ts.Node} node
 * @returns {boolean}
 */
const isStatic = node => ts.getModifiers(/** @type {ts.HasModifiers} */ (node))?.some(modifier => modifier.kind === ts.SyntaxKind.StaticKeyword) ?? false;

/**
 * @param {Scope} scope
 * @returns {boolean}
 */
const isClassStaticInitializer = scope => scope.kind === 'static-block' || (scope.kind === 'class-field' && isStatic(scope.node));

/**
 * ESLint's isFromSeparateExecutionContext.
 *
 * @param {Reference} reference
 * @param {Variable} variable
 * @returns {boolean}
 */
const isFromSeparateExecutionContext = (reference, variable) => {
  /** @type {Scope|undefined} */
  let scope = reference.from;
  while (scope && variable.scope.variableScope !== scope.variableScope) {
    /** @type {Scope} */
    const outer = scope.variableScope;
    if (!(isClassStaticInitializer(outer) || isImmediatelyInvoked(outer))) return true;
    scope = outer.parent;
  }
  return false;
};

/**
 * Where ESLint stops climbing from a definition: functions, classes, catch, import and export.
 *
 * @param node
 */
const isSentinel = (/** @type {ts.Node} */ node) => ts.isFunctionLike(node) || ts.isClassLike(node) || ts.isCatchClause(node) ||
  ts.isImportDeclaration(node) || ts.isExportDeclaration(node);

/**
 * ESLint's isEvaluatedDuringInitialization.
 *
 * @param {Reference} reference
 * @param {Variable} variable
 * @returns {boolean}
 */
const isEvaluatedDuringInitialization = (reference, variable) => {
  if (isFromSeparateExecutionContext(reference, variable)) return false;
  const location = reference.identifier.end;
  const definition = variable.defs[0];
  if (!definition) return false;
  if (definition.kind === 'class') {
    const declaration = /** @type {ts.ClassLikeDeclaration} */ (definition.node);
    const inStaticInitializer = declaration.members.some(member => (ts.isClassStaticBlockDeclaration(member) && inRange(member, location)) ||
      (ts.isPropertyDeclaration(member) && isStatic(member) && member.initializer !== undefined && inRange(member.initializer, location)));
    return inRange(declaration, location) && !inStaticInitializer;
  }
  /** @type {ts.Node|undefined} */
  let node = definition.name.parent;
  while (node) {
    if (ts.isVariableDeclaration(node)) {
      if (node.initializer && inRange(node.initializer, location)) return true;
      const loop = node.parent.parent;
      if ((ts.isForInStatement(loop) || ts.isForOfStatement(loop)) && inRange(loop.expression, location)) return true;
      break;
    }
    if ((ts.isBindingElement(node) || ts.isParameter(node)) && node.initializer && inRange(node.initializer, location)) return true;
    if (isSentinel(node)) break;
    node = node.parent;
  }
  return false;
};

/**
 * no-use-before-define with `{ functions: false, classes: false, variables: false }`.
 *
 * @param {Variable[]} variables
 * @returns {ts.Identifier[]}
 */
export function noUseBeforeDefine (variables) {
  /** @type {ts.Identifier[]} */
  const reported = [];
  for (const variable of variables) {
    const definition = variable.defs[0];
    if (!definition || definition.kind === 'function') continue;
    const sameContextOnly = ['var', 'let', 'const', 'class'].includes(definition.kind);
    for (const reference of variable.references) {
      if (reference.init) continue;
      if (sameContextOnly && isFromSeparateExecutionContext(reference, variable)) continue;
      if (reference.identifier.end < definition.name.end || isEvaluatedDuringInitialization(reference, variable)) {
        reported.push(reference.identifier);
      }
    }
  }
  return reported;
}

/**
 * ESLint's getModifyingReferences: the writes that do not initialize, one per identifier (a
 * destructuring default can write the same identifier twice).
 *
 * @param {Variable} variable
 * @returns {ts.Identifier[]}
 */
const modifyingReferences = variable => variable.references
  .filter((reference, index, references) => reference.write && !reference.init && (index === 0 || references[index - 1]?.identifier !== reference.identifier))
  .map(reference => reference.identifier);

/**
 * no-const-assign: every modifying reference to a `const`, `using` or `await using` binding.
 *
 * @param {Variable[]} variables
 * @returns {ts.Identifier[]}
 */
export const noConstAssign = variables => variables.filter(variable => variable.defs[0]?.kind === 'const').flatMap(modifyingReferences);

/**
 * no-class-assign: every modifying reference to a class's name, outside the class (its declaration's
 * binding) and inside it (the class scope's own binding).
 *
 * @param {Variable[]} variables
 * @returns {ts.Identifier[]}
 */
export const noClassAssign = variables => variables.filter(variable => variable.defs[0]?.kind === 'class').flatMap(modifyingReferences);

/**
 * no-func-assign: every modifying reference to a function declaration's name, or to a function
 * expression's own name inside it, when that is the variable's first definition.
 *
 * @param {Variable[]} variables
 * @returns {ts.Identifier[]}
 */
export const noFuncAssign = variables => variables.filter(variable => variable.defs[0]?.kind === 'function').flatMap(modifyingReferences);
