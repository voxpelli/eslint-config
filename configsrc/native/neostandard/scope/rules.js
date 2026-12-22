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

/**
 * ESTree has no parentheses: the parent a node has there.
 *
 * @param {ts.Node} node
 * @returns {ts.Node}
 */
const esParent = (node) => {
  let parent = node.parent;
  while (ts.isParenthesizedExpression(parent)) parent = parent.parent;
  return parent;
};

/**
 * @param {ts.Node} node
 * @returns {node is ts.BinaryExpression}
 */
const isComma = node => ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.CommaToken;

/**
 * ESLint's isUnusedExpression: the value of node is thrown away (an expression statement, or a
 * sequence's operand other than its last, or the last of an unused sequence). TypeScript nests a
 * sequence to the left, so a left operand at any depth is not the last.
 *
 * @param {ts.Node} node
 * @returns {boolean}
 */
const isUnusedExpression = (node) => {
  let current = node;
  while (isComma(esParent(current))) {
    const sequence = /** @type {ts.BinaryExpression} */ (esParent(current));
    if (skipParentheses(sequence.left) === current) return true;
    current = sequence;
  }
  return ts.isExpressionStatement(esParent(current));
};

/** @param {ts.Node} node */
const isFunctionNode = node => ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isArrowFunction(node) ||
  ts.isMethodDeclaration(node) || ts.isConstructorDeclaration(node) || ts.isGetAccessorDeclaration(node) || ts.isSetAccessorDeclaration(node);

/** @param {ts.Node} node */
const isLoop = node => ts.isForStatement(node) || ts.isForInStatement(node) || ts.isForOfStatement(node) ||
  ts.isWhileStatement(node) || ts.isDoStatement(node);

/**
 * ESLint's astUtils.isInLoop: inside a loop, without crossing a function.
 *
 * @param {ts.Node} node
 * @returns {boolean}
 */
const isInLoop = (node) => {
  for (let current = node; current && !isFunctionNode(current); current = current.parent) {
    if (isLoop(current)) return true;
  }
  return false;
};

/**
 * @param {ts.Node} inner
 * @param {ts.Node} outer
 * @returns {boolean}
 */
const isInside = (inner, outer) => inner.getStart() >= outer.getStart() && inner.end <= outer.end;

/**
 * The TypeScript kinds whose ESTree types end in Statement or Declaration (ESLint's STATEMENT_TYPE).
 *
 * @param {ts.Node} node
 * @returns {boolean}
 */
const isStatementType = (node) => {
  const { kind } = node;
  return kind === ts.SyntaxKind.Block || (kind >= ts.SyntaxKind.EmptyStatement && kind <= ts.SyntaxKind.DebuggerStatement) ||
    ts.isVariableDeclarationList(node) || ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node) ||
    ts.isImportDeclaration(node) || ts.isExportDeclaration(node) || ts.isExportAssignment(node);
};

/**
 * ESLint's isStorableFunction: the function, inside the right-hand side, may be kept and called later.
 *
 * @param {ts.Node} fn
 * @param {ts.Node} rhs
 * @returns {boolean}
 */
const isStorableFunction = (fn, rhs) => {
  let node = fn;
  let parent = esParent(fn);
  while (parent && isInside(parent, rhs)) {
    if (isComma(parent)) {
      if (skipParentheses(parent.left) === node) return false;
    } else if (ts.isCallExpression(parent) || ts.isNewExpression(parent)) {
      return skipParentheses(parent.expression) !== node;
    } else if (isAssignment(parent) || ts.isTaggedTemplateExpression(parent) || ts.isYieldExpression(parent)) {
      return true;
    } else if (isStatementType(parent)) {
      return true;
    }
    node = parent;
    parent = esParent(parent);
  }
  return false;
};

/**
 * @param {ts.Node} node
 * @returns {ts.Node|undefined} the nearest function around node (ESLint's getUpperFunction)
 */
const upperFunction = (node) => {
  for (let current = node.parent; current; current = current.parent) {
    if (isFunctionNode(current)) return current;
  }
  return undefined;
};

/** @param {ts.BinaryExpression} node */
const isLogicalAssignment = node => [ts.SyntaxKind.AmpersandAmpersandEqualsToken, ts.SyntaxKind.BarBarEqualsToken, ts.SyntaxKind.QuestionQuestionEqualsToken].includes(node.operatorToken.kind);

/**
 * ESLint's isReadForItself: a read that only feeds the variable itself (`a += 1`, `a++`,
 * `a = a + 1`), unless inside a function that may be stored.
 *
 * @param {Reference} reference
 * @param {ts.Node|undefined} rhs
 * @returns {boolean}
 */
const isReadForItself = (reference, rhs) => {
  const id = reference.identifier;
  const parent = esParent(id);
  if (!reference.read) return false;
  if (isAssignment(parent) && skipParentheses(parent.left) === id && isUnusedExpression(parent) && !isLogicalAssignment(parent)) return true;
  if ((ts.isPrefixUnaryExpression(parent) || ts.isPostfixUnaryExpression(parent)) && isUnusedExpression(parent)) return true;
  if (!rhs || !isInside(id, rhs)) return false;
  const fn = upperFunction(id);
  return !(fn && isInside(fn, rhs) && isStorableFunction(fn, rhs));
};

/**
 * ESLint's getRhsNode: the right-hand side of an unused assignment to the variable, whose reads of
 * it are reads for itself, unless the variable can be used later (another function, or a loop).
 *
 * @param {Reference} reference
 * @param {ts.Node|undefined} previous
 * @returns {ts.Node|undefined}
 */
const rhsOf = (reference, previous) => {
  const id = reference.identifier;
  const parent = esParent(id);
  const variable = /** @type {Variable} */ (reference.resolved);
  const canBeUsedLater = reference.from.variableScope !== variable.scope.variableScope || isInLoop(id);
  if (previous && isInside(id, previous)) return previous;
  if (isAssignment(parent) && isUnusedExpression(parent) && skipParentheses(parent.left) === id && !canBeUsedLater) return parent.right;
  return undefined;
};

/**
 * ESLint's isForInOfRef: the target of a for-in or for-of whose body starts with `return`.
 *
 * @param {Reference} reference
 * @returns {boolean}
 */
const isForInOfRef = (reference) => {
  /** @type {ts.Node} */
  let target = esParent(reference.identifier);
  if (ts.isVariableDeclaration(target)) target = target.parent.parent;
  if (!ts.isForInStatement(target) && !ts.isForOfStatement(target)) return false;
  const first = ts.isBlock(target.statement) ? target.statement.statements[0] : target.statement;
  return first !== undefined && ts.isReturnStatement(first);
};

/**
 * @param {Variable} variable
 * @returns {ts.Node[]} the functions the variable names (ESLint's getFunctionDefinitions)
 */
const functionDefinitions = (variable) => {
  /** @type {ts.Node[]} */
  const functions = [];
  for (const { kind, node } of variable.defs) {
    if (kind === 'function' && ts.isFunctionDeclaration(node)) functions.push(node);
    const init = ts.isVariableDeclaration(node) && node.initializer ? skipParentheses(node.initializer) : undefined;
    if (init && (ts.isFunctionExpression(init) || ts.isArrowFunction(init))) functions.push(init);
  }
  return functions;
};

/**
 * ESLint's isUsedVariable.
 *
 * @param {Variable} variable
 * @returns {boolean}
 */
export const isUsedVariable = (variable) => {
  const functions = functionDefinitions(variable);
  /** @type {ts.Node|undefined} */
  let rhs;
  return variable.references.some((reference) => {
    if (isForInOfRef(reference)) return true;
    const forItself = isReadForItself(reference, rhs);
    rhs = rhsOf(reference, rhs);
    if (!reference.read || forItself) return false;
    if (functions.length === 0) return true;
    for (let scope = /** @type {Scope|undefined} */ (reference.from); scope; scope = scope.parent) {
      if (functions.includes(scope.node)) return false;
    }
    return true;
  });
};

/** @param {ts.Node} node */
const isExportedNode = node => ts.getModifiers(/** @type {ts.HasModifiers} */ (node))?.some(modifier => modifier.kind === ts.SyntaxKind.ExportKeyword) ?? false;

/**
 * ESLint's isExported: declared in an export declaration.
 *
 * @param {Variable} variable
 * @returns {boolean}
 */
const isExported = (variable) => {
  const def = variable.defs[0];
  if (!def || def.kind === 'parameter') return false;
  if (ts.isVariableDeclaration(def.node)) return isExportedNode(def.node.parent.parent);
  return (ts.isFunctionDeclaration(def.node) || ts.isClassDeclaration(def.node)) && isExportedNode(def.node);
};

/**
 * ESLint's hasRestSibling, for a definition's or a reference's identifier: a property (not the
 * rest element itself) of an object pattern that ends in a rest element.
 *
 * @param {ts.Identifier} identifier
 * @returns {boolean}
 */
const hasRestSibling = (identifier) => {
  const parent = esParent(identifier);
  if (ts.isBindingElement(parent) && ts.isObjectBindingPattern(parent.parent)) {
    return !parent.dotDotDotToken && parent.name === identifier && Boolean(parent.parent.elements.at(-1)?.dotDotDotToken);
  }
  // An assignment pattern: `({ a, ...rest } = value)` and `({ key: a, ...rest } = value)`.
  if ((ts.isShorthandPropertyAssignment(parent) && !parent.objectAssignmentInitializer) || (ts.isPropertyAssignment(parent) && skipParentheses(parent.initializer) === identifier)) {
    return ts.isObjectLiteralExpression(parent.parent) && ts.isSpreadAssignment(parent.parent.properties.at(-1) ?? parent);
  }
  return false;
};

/** The identifiers no-unused-vars reports for a variable that has been written (its message differs). */
export const assignedUnused = new WeakSet();

/**
 * no-unused-vars with neostandard's options (`args: 'none'`, `caughtErrors: 'none'`,
 * `ignoreRestSiblings: true`, `vars: 'all'`): each variable never read, other than by itself, at
 * its last write in its own function scope, else at its first definition.
 *
 * @param {Variable[]} variables
 * @returns {ts.Identifier[]}
 */
export function noUnusedVars (variables) {
  /** @type {ts.Identifier[]} */
  const reported = [];
  for (const variable of variables) {
    const def = variable.defs[0];
    if (!def) continue;
    // A function expression's own name, and a class's name inside the class.
    if (variable.scope.kind === 'function-name' || variable.scope.kind === 'class') continue;
    if (def.kind === 'parameter' || def.kind === 'catch') continue;
    if (isUsedVariable(variable) || isExported(variable)) continue;
    if (variable.defs.some(({ name }) => hasRestSibling(name)) || variable.references.some(({ identifier }) => hasRestSibling(identifier))) continue;
    const writes = variable.references.filter(reference => reference.write && reference.from.variableScope === variable.scope.variableScope);
    const at = writes.at(-1)?.identifier ?? def.name;
    if (variable.references.some(reference => reference.write)) assignedUnused.add(at);
    reported.push(at);
  }
  return reported;
}

// no-unmodified-loop-condition, with neostandard's options (checkConditionalExpressions off). Its
// patterns test ESTree node types; these are their TypeScript counterparts. TypeScript's `import(x)`
// is a call, ESTree's an ImportExpression, which is neither.

/**
 * @param {ts.Node} node
 * @returns {boolean}
 */
const isEsCall = node => ts.isCallExpression(node) && node.expression.kind !== ts.SyntaxKind.ImportKeyword;

/**
 * @param {ts.Node} node
 * @returns {boolean}
 */
const isMember = node => ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node);

/**
 * @param {ts.Node} node
 * @returns {node is ts.MethodDeclaration | ts.GetAccessorDeclaration | ts.SetAccessorDeclaration | ts.ConstructorDeclaration}
 */
const isMethod = node => ts.isMethodDeclaration(node) || ts.isGetAccessorDeclaration(node) || ts.isSetAccessorDeclaration(node) ||
  ts.isConstructorDeclaration(node);

/**
 * ESLint's SENTINEL_PATTERN: a call, class, function, member, `new` or `yield` expression, or a
 * statement or declaration. A method is a function expression in ESTree, but its computed name is
 * outside it.
 *
 * @param {ts.Node} node
 * @param {ts.Node} child
 * @returns {boolean}
 */
const isLoopSentinel = (node, child) => {
  if (isMethod(node)) return child !== node.name;
  return isEsCall(node) || isMember(node) || ts.isNewExpression(node) || ts.isYieldExpression(node) || ts.isClassLike(node) ||
    ts.isFunctionExpression(node) || ts.isArrowFunction(node) || ts.isFunctionDeclaration(node) || ts.isBlock(node) ||
    (node.kind >= ts.SyntaxKind.FirstStatement && node.kind <= ts.SyntaxKind.LastStatement) || ts.isVariableDeclarationList(node) ||
    ts.isImportDeclaration(node) || ts.isExportDeclaration(node) || ts.isExportAssignment(node);
};

/**
 * ESTree's BinaryExpression: not a logical, assignment or sequence expression, which TypeScript
 * also calls binary.
 *
 * @param {ts.Node} node
 * @returns {boolean}
 */
const isEsBinary = node => ts.isBinaryExpression(node) && !isAssignment(node) && !isComma(node) &&
  ![ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(/** @type {ts.BinaryExpression} */ (node).operatorToken.kind);

/**
 * ESLint's hasDynamicExpressions: a call, member, `new`, tagged template or `yield` anywhere in
 * root, functions and classes skipped (a method's computed name is not inside its function).
 *
 * @param {ts.Node} root
 * @returns {boolean}
 */
const hasDynamicExpressions = (root) => {
  /** @type {(node: ts.Node) => boolean} */
  const visit = (node) => {
    if (isEsCall(node) || isMember(node) || ts.isNewExpression(node) || ts.isTaggedTemplateExpression(node) || ts.isYieldExpression(node)) return true;
    if (ts.isArrowFunction(node) || ts.isFunctionExpression(node) || ts.isClassExpression(node)) return false;
    if (isMethod(node)) return node.name !== undefined && ts.isComputedPropertyName(node.name) && visit(node.name);
    return ts.forEachChild(node, child => visit(child) || undefined) ?? false;
  };
  return visit(root);
};

/** @typedef {{ reference: Reference, group: ts.Node|undefined, loop: ts.WhileStatement|ts.DoStatement|ts.ForStatement, modified: boolean }} LoopCondition */

/**
 * ESLint's toLoopCondition: the reference is (part of) a loop's test, up to the first sentinel;
 * a binary or conditional expression on the way groups it, unless it has dynamic parts.
 *
 * @param {Reference} reference
 * @returns {LoopCondition|undefined}
 */
const toLoopCondition = (reference) => {
  if (reference.init) return;
  /** @type {ts.Node|undefined} */
  let group;
  /** @type {ts.Node} */
  let child = reference.identifier;
  /** @type {ts.Node|undefined} */
  let node = esParent(child);
  while (node && !ts.isSourceFile(node)) {
    if (isLoopSentinel(node, child)) {
      if ((ts.isWhileStatement(node) || ts.isDoStatement(node)) && skipParentheses(node.expression) === child) return { group, loop: node, modified: false, reference };
      if (ts.isForStatement(node) && node.condition && skipParentheses(node.condition) === child) return { group, loop: node, modified: false, reference };
      return;
    }
    if (isEsBinary(node) || ts.isConditionalExpression(node)) {
      if (hasDynamicExpressions(node)) return;
      group = node;
    }
    child = node;
    node = esParent(node);
  }
};

/**
 * ESLint's isInLoop: inside the loop, and for a `for`, not in its initializer.
 *
 * @param {LoopCondition} condition
 * @param {Reference} reference
 * @returns {boolean}
 */
const isInConditionLoop = ({ loop }, reference) => isInside(reference.identifier, loop) &&
  !(ts.isForStatement(loop) && loop.initializer !== undefined && isInside(reference.identifier, loop.initializer));

/**
 * ESLint's isWriteReference: an initializer writes only for `var`.
 *
 * @param {Reference} reference
 * @returns {boolean}
 */
const isLoopWrite = reference => (reference.init ? reference.resolved?.defs[0]?.kind === 'var' && reference.write : reference.write);

/**
 * ESLint's hasModifierInLoop: the write is in the loop, or in a named function declaration that
 * the loop calls (the nearest function declaration around the write, through any function
 * expression or arrow; looked up from the scope above the write's).
 *
 * @param {LoopCondition} condition
 * @param {Reference} modifier
 * @returns {boolean}
 */
const hasModifierInLoop = (condition, modifier) => {
  if (isInConditionLoop(condition, modifier)) return true;
  /** @type {ts.Node|undefined} */
  let node = modifier.identifier;
  while (node && !ts.isFunctionDeclaration(node)) node = node.parent;
  if (!node || !ts.isFunctionDeclaration(node) || !node.name || !modifier.from.parent) return false;
  const fn = variableByName(modifier.from.parent, node.name.text);
  return Boolean(fn?.references.some(reference => isInConditionLoop(condition, reference)));
};

/**
 * no-unmodified-loop-condition: a variable in a loop's test that nothing in the loop writes. The
 * conditions of one binary or conditional expression are reported only if none is written,
 * across variables.
 *
 * @param {Variable[]} variables every variable, the configured globals included
 * @returns {ts.Identifier[]}
 */
export function noUnmodifiedLoopCondition (variables) {
  /** @type {ts.Identifier[]} */
  const reported = [];
  /** @type {Map<ts.Node, LoopCondition[]>} */
  const groups = new Map();
  for (const variable of variables) {
    /** @type {LoopCondition[]} */
    const conditions = [];
    for (const reference of variable.references) {
      const condition = toLoopCondition(reference);
      if (condition) conditions.push(condition);
    }
    if (!conditions.length) continue;
    for (const condition of conditions) {
      if (condition.group) groups.set(condition.group, [...(groups.get(condition.group) ?? []), condition]);
    }
    const modifiers = variable.references.filter(isLoopWrite);
    for (const condition of conditions) {
      condition.modified = modifiers.some(modifier => hasModifierInLoop(condition, modifier));
      if (!condition.modified && !condition.group) reported.push(condition.reference.identifier);
    }
  }
  for (const conditions of groups.values()) {
    if (conditions.every(condition => !condition.modified)) for (const condition of conditions) reported.push(condition.reference.identifier);
  }
  return reported;
}

// no-import-assign. ESTree tells patterns from literals by type; TypeScript does not, so a literal
// is a pattern by where it stands.

/**
 * An array or object literal that is a destructuring target: an assignment's left, a for-in or
 * for-of's left, or a part of such a pattern.
 *
 * @param {ts.Node} node
 * @returns {boolean}
 */
const isDestructuringTarget = (node) => {
  const { parent } = node;
  if (isAssignment(parent)) return parent.operatorToken.kind === ts.SyntaxKind.EqualsToken && parent.left === node;
  if (ts.isForInStatement(parent) || ts.isForOfStatement(parent)) return parent.initializer === node;
  if (ts.isArrayLiteralExpression(parent)) return isDestructuringTarget(parent);
  if (ts.isSpreadElement(parent)) return ts.isArrayLiteralExpression(parent.parent) && isDestructuringTarget(parent.parent);
  if (ts.isPropertyAssignment(parent)) return parent.initializer === node && isDestructuringTarget(parent.parent);
  if (ts.isSpreadAssignment(parent)) return isDestructuringTarget(parent.parent);
  return false;
};

/**
 * An `=` that ESTree calls an AssignmentPattern: a default inside a destructuring target.
 *
 * @param {ts.Node} node
 * @returns {boolean}
 */
const isPatternDefault = node => isAssignment(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
  ((ts.isArrayLiteralExpression(node.parent) && isDestructuringTarget(node.parent)) ||
    (ts.isPropertyAssignment(node.parent) && node.parent.initializer === node && isDestructuringTarget(node.parent.parent)));

/**
 * ESLint's isAssignmentLeft, for a member expression.
 *
 * @param {ts.Node} member
 * @returns {boolean}
 */
const isAssignmentLeft = (member) => {
  const parent = esParent(member);
  if (isAssignment(parent)) return skipParentheses(parent.left) === member;
  if (ts.isArrayLiteralExpression(parent)) return isDestructuringTarget(parent);
  if (ts.isPropertyAssignment(parent)) return skipParentheses(parent.initializer) === member && isDestructuringTarget(parent.parent);
  if (ts.isSpreadElement(parent)) return ts.isArrayLiteralExpression(parent.parent) && isDestructuringTarget(parent.parent);
  if (ts.isSpreadAssignment(parent)) return isDestructuringTarget(parent.parent);
  return false;
};

/**
 * @param {ts.Node} node
 * @returns {boolean}
 */
const isUpdate = node => (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
  (node.operator === ts.SyntaxKind.PlusPlusToken || node.operator === ts.SyntaxKind.MinusMinusToken);

/** ESLint's WellKnownMutationFunctions. */
const MUTATION_FUNCTIONS = {
  Object: /^(?:assign|definePropert(?:y|ies)|freeze|setPrototypeOf)$/u,
  Reflect: /^(?:(?:define|delete)Property|set(?:PrototypeOf)?)$/u,
};

/**
 * ESLint's getStaticPropertyName, for the names the mutation functions have.
 *
 * @param {ts.Node} member
 * @returns {string|undefined}
 */
const staticName = (member) => {
  if (ts.isPropertyAccessExpression(member)) return ts.isIdentifier(member.name) ? member.name.text : undefined;
  if (ts.isElementAccessExpression(member)) {
    const key = skipParentheses(member.argumentExpression);
    if (ts.isStringLiteral(key) || ts.isNoSubstitutionTemplateLiteral(key)) return key.text;
  }
};

/**
 * ESLint's isArgumentOfWellKnownMutationFunction: the first argument of Object.assign() and the
 * like, where `Object` or `Reflect` is the global one: its reference resolves to no declaration,
 * as eslint-utils' findVariable looks it up from the innermost scope.
 *
 * @param {ts.Identifier} identifier
 * @param {Set<ts.Node>} resolved the identifiers of references that resolve to a declaration
 * @returns {boolean}
 */
const isMutationArgument = (identifier, resolved) => {
  const call = esParent(identifier);
  if (!ts.isCallExpression(call) || call.expression.kind === ts.SyntaxKind.ImportKeyword || !call.arguments[0] || skipParentheses(call.arguments[0]) !== identifier) return false;
  const callee = skipParentheses(call.expression);
  if (!ts.isPropertyAccessExpression(callee) && !ts.isElementAccessExpression(callee)) return false;
  const object = skipParentheses(callee.expression);
  if (!ts.isIdentifier(object) || !(object.text === 'Object' || object.text === 'Reflect')) return false;
  const name = staticName(callee);
  return name !== undefined && MUTATION_FUNCTIONS[object.text].test(name) && !resolved.has(object);
};

/**
 * ESLint's isMemberWrite: a member of the namespace is written, deleted or iterated into, or the
 * namespace is handed to a mutation function.
 *
 * @param {ts.Identifier} identifier
 * @param {Set<ts.Node>} resolved
 * @returns {boolean}
 */
const isMemberWrite = (identifier, resolved) => {
  const member = esParent(identifier);
  if ((ts.isPropertyAccessExpression(member) || ts.isElementAccessExpression(member)) && skipParentheses(member.expression) === identifier) {
    const parent = esParent(member);
    if (isAssignmentLeft(member) || isUpdate(parent) || ts.isDeleteExpression(parent)) return true;
    if ((ts.isForInStatement(parent) || ts.isForOfStatement(parent)) && skipParentheses(parent.initializer) === member) return true;
  }
  return isMutationArgument(identifier, resolved);
};

/**
 * ESLint's getWriteNode: the nearest assignment, update, unary expression, call, for-in or for-of
 * around the identifier (an ESTree assignment pattern is not an assignment).
 *
 * @param {ts.Identifier} identifier
 * @returns {ts.Node}
 */
const writeNode = (identifier) => {
  /** @type {ts.Node} */
  let node = identifier.parent;
  while (!ts.isSourceFile(node)) {
    if ((isAssignment(node) && !isPatternDefault(node)) || ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node) ||
      ts.isTypeOfExpression(node) || ts.isVoidExpression(node) || ts.isDeleteExpression(node) ||
      (ts.isCallExpression(node) && node.expression.kind !== ts.SyntaxKind.ImportKeyword) ||
      ts.isForInStatement(node) || ts.isForOfStatement(node)) return node;
    node = node.parent;
  }
  return identifier;
};

/** The node no-import-assign reports each identifier at. */
export const importWriteNode = new WeakMap();
/** The identifiers no-import-assign reports as a namespace's members written. */
export const importMemberWrites = new WeakSet();

/**
 * no-import-assign: an imported binding written, or a namespace import's members.
 *
 * @param {Variable[]} variables
 * @returns {ts.Identifier[]}
 */
export function noImportAssign (variables) {
  /** @type {ts.Identifier[]} */
  const reported = [];
  /** @type {Set<ts.Node>} */
  const resolved = new Set(variables.flatMap(variable => variable.references.map(reference => reference.identifier)));
  for (const variable of variables) {
    if (variable.defs[0]?.kind !== 'import') continue;
    const checkMembers = variable.defs.some(def => ts.isNamespaceImport(def.name.parent));
    for (const reference of variable.references) {
      const { identifier } = reference;
      if (reference.write) {
        importWriteNode.set(identifier, writeNode(identifier));
        reported.push(identifier);
      } else if (checkMembers && isMemberWrite(identifier, resolved)) {
        importWriteNode.set(identifier, writeNode(identifier));
        importMemberWrites.add(identifier);
        reported.push(identifier);
      }
    }
  }
  return reported;
}

// no-obj-calls, with what it uses of eslint-utils' ReferenceTracker (MIT, Copyright Toru Nagashima;
// NOTICE.md): the global references it follows, through aliases, destructuring and the global
// objects (`globalThis.Math`).

/** ESLint's nonCallableGlobals. */
const NON_CALLABLE = ['Atomics', 'JSON', 'Math', 'Reflect', 'Intl', 'Temporal', 'globalThis'];
/** ReferenceTracker's default globalObjectNames. */
const GLOBAL_OBJECTS = ['global', 'globalThis', 'self', 'window'];


/**
 * ReferenceTracker's isPassThrough: the value goes on to the parent as it is (either side of a
 * logical expression, a conditional's branches, a sequence's last expression).
 *
 * @param {ts.Node} node
 * @returns {boolean}
 */
const isPassThrough = (node) => {
  const parent = esParent(node);
  if (ts.isConditionalExpression(parent)) return skipParentheses(parent.whenTrue) === node || skipParentheses(parent.whenFalse) === node;
  if (ts.isBinaryExpression(parent)) {
    const { kind } = parent.operatorToken;
    if (kind === ts.SyntaxKind.AmpersandAmpersandToken || kind === ts.SyntaxKind.BarBarToken || kind === ts.SyntaxKind.QuestionQuestionToken) return true;
    if (kind === ts.SyntaxKind.CommaToken) return skipParentheses(parent.right) === node;
  }
  return false;
};

/**
 * getStaticPropertyName, for a property of a destructuring pattern (a rest has none).
 *
 * @param {ts.Node} property
 * @returns {string|undefined}
 */
const patternKey = (property) => {
  /** @type {ts.PropertyName|undefined} */
  let name;
  if (ts.isBindingElement(property)) {
    if (property.dotDotDotToken) return;
    name = property.propertyName ?? /** @type {ts.PropertyName} */ (property.name);
  } else if (ts.isPropertyAssignment(property) || ts.isShorthandPropertyAssignment(property)) {
    name = property.name;
  } else {
    return;
  }
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNoSubstitutionTemplateLiteral(name)) return name.text;
  if (ts.isComputedPropertyName(name)) {
    const key = skipParentheses(name.expression);
    if (ts.isStringLiteral(key) || ts.isNoSubstitutionTemplateLiteral(key)) return key.text;
  }
};

/**
 * eslint-utils' ReferenceTracker#iterateGlobalReferences for `{ [name]: { [CALL]: true,
 * [CONSTRUCT]: true } }`: each call or `new` of the named globals, directly, through a global
 * object, or through a variable or property it was stored in, with the path it was reached by. A
 * call is listed once for each way a global reaches it, as the tracker does.
 *
 * @param {Variable[]} variables
 * @param {Map<string, Variable>} globals the configured globals, as variables
 * @param {string[]} names the globals to follow
 * @returns {Array<{ call: ts.CallExpression|ts.NewExpression, path: string[] }>}
 */
export function trackGlobalCalls (variables, globals, names) {
  /** @type {Map<ts.Node, Variable>} */
  const declared = new Map();
  /** @type {Map<ts.Node, Variable>} */
  const referenced = new Map();
  for (const variable of [...variables, ...globals.values()]) {
    for (const def of variable.defs) declared.set(def.name, variable);
    for (const reference of variable.references) referenced.set(reference.identifier, variable);
  }
  /** @type {Array<{ call: ts.CallExpression|ts.NewExpression, path: string[] }>} */
  const reported = [];
  /** @type {Variable[]} */
  const stack = [];
  const report = (/** @type {ts.CallExpression|ts.NewExpression} */ call, /** @type {string[]} */ path) => {
    reported.push({ call, path });
  };

  /**
   * @param {ts.Node} root
   * @param {string[]} path
   * @param {boolean} traced whether path names one of names (else it is a global object)
   */
  const properties = (root, path, traced) => {
    let node = root;
    while (isPassThrough(node)) node = esParent(node);
    const parent = esParent(node);
    if ((ts.isPropertyAccessExpression(parent) || ts.isElementAccessExpression(parent)) && skipParentheses(parent.expression) === node) {
      if (traced) return;
      const key = staticName(parent);
      if (key === undefined || !names.includes(key)) return;
      properties(parent, [...path, key], true);
      return;
    }
    if ((ts.isCallExpression(parent) && parent.expression.kind !== ts.SyntaxKind.ImportKeyword) || ts.isNewExpression(parent)) {
      if (traced && skipParentheses(parent.expression) === node) report(parent, path);
      return;
    }
    if (isAssignment(parent)) {
      if (skipParentheses(parent.right) !== node) return;
      lhs(parent.left, path, traced);
      if (!isPatternDefault(parent)) properties(parent, path, traced);
      return;
    }
    if ((ts.isBindingElement(parent) || ts.isParameter(parent) || ts.isVariableDeclaration(parent)) && parent.initializer && skipParentheses(parent.initializer) === node) {
      lhs(parent.name, path, traced);
      return;
    }
    if (ts.isShorthandPropertyAssignment(parent) && parent.objectAssignmentInitializer && skipParentheses(parent.objectAssignmentInitializer) === node) {
      lhs(parent.name, path, traced);
    }
  };

  /**
   * @param {Variable} variable
   * @param {string[]} path
   * @param {boolean} traced
   */
  const references = (variable, path, traced) => {
    if (stack.includes(variable)) return;
    stack.push(variable);
    for (const reference of variable.references) {
      if (!reference.read) continue;
      properties(reference.identifier, path, traced);
    }
    stack.pop();
  };

  /**
   * @param {ts.Node} pattern
   * @param {string[]} path
   * @param {boolean} traced
   */
  const lhs = (pattern, path, traced) => {
    const target = skipParentheses(pattern);
    if (ts.isIdentifier(target)) {
      const variable = declared.get(target) ?? referenced.get(target);
      if (variable) references(variable, path, traced);
      return;
    }
    if (isAssignment(target) && target.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      lhs(target.left, path, traced);
      return;
    }
    if (traced || !(ts.isObjectBindingPattern(target) || ts.isObjectLiteralExpression(target))) return;
    for (const property of ts.isObjectBindingPattern(target) ? target.elements : target.properties) {
      const key = patternKey(property);
      if (key === undefined || !names.includes(key)) continue;
      if (ts.isBindingElement(property)) lhs(property.name, [...path, key], true);
      else if (ts.isPropertyAssignment(property)) lhs(property.initializer, [...path, key], true);
      else if (ts.isShorthandPropertyAssignment(property)) lhs(property.name, [...path, key], true);
    }
  };

  const unmodified = (/** @type {string} */ name) => {
    const variable = globals.get(name);
    return variable && !variable.references.some(reference => reference.write) ? variable : undefined;
  };
  for (const name of names) {
    const variable = unmodified(name);
    if (variable) references(variable, [name], true);
  }
  for (const name of GLOBAL_OBJECTS) {
    const variable = unmodified(name);
    if (variable) references(variable, [], false);
  }
  return reported;
}

/**
 * no-obj-calls: a call or `new` of Math, JSON and the other global objects that are not functions,
 * directly, through a global object, or through a variable or property it was stored in.
 *
 * @param {Variable[]} variables
 * @param {Map<string, Variable>} globals the configured globals, as variables
 * @returns {Array<{ at: ts.Node, message: string }>} a call may be reported once for each way a
 *   global reaches it, as ESLint does
 */
export function noObjCalls (variables, globals) {
  return trackGlobalCalls(variables, globals, NON_CALLABLE).map(({ call, path }) => {
    // ESLint's getReportNodeName: an identifier's name, a member's static name (null when it has
    // none), and for anything else no name at all ('undefined').
    const callee = skipParentheses(call.expression);
    let name = 'undefined';
    if (ts.isIdentifier(callee)) name = callee.text;
    else if (ts.isPropertyAccessExpression(callee) || ts.isElementAccessExpression(callee)) name = staticName(callee) ?? 'null';
    const [ref] = path;
    return { at: call, message: name === ref ? `'${name}' is not a function.` : `'${name}' is reference to '${ref}', which is not a function.` };
  });
}
