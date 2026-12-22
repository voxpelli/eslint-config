// A reachability pass over TypeScript's parser, for the scope owner's flow rules: no-unreachable,
// no-fallthrough and array-callback-return (ADR 0026: candidates, off by default). Moved here
// from the flow spike (native/experiments/flow, whose measurements and README it carries).
//
// The path model is our own: a boolean "is the current point reachable", not ESLint's segment
// graph. Its rules were read from ESLint's code-path analysis and checked against ESLint. The
// rules' own parts are ported from ESLint 10.16.0 (MIT, Copyright OpenJS Foundation and other
// contributors; NOTICE.md): no-unreachable's grouping of consecutive statements, no-fallthrough's
// comment lookup and patterns, array-callback-return's test for a callback and its message's
// function name, and the analyzer's isIdentifierReference and literal loop tests. ESLint is not
// imported. What the model encodes:
//
// - return and throw end the path; return goes through a `finally`, as does throw.
// - break and continue jump straight to their target, past any `finally`.
// - A loop whose test is a literal truthy value (or a `for` with no test) exits only by break.
//   A falsy literal test does not make the body unreachable.
// - A `catch` is reachable when the end of its `try` is, or when something in the `try` can throw:
//   a reachable throw, yield, call, `new`, member access or identifier reference.
// - A `finally` is reachable from the normal ends of `try` and `catch`, and from the returns,
//   throws and throwable points that it intercepts; after it, those continue outward.
// - A switch without `default` can skip every case.
// - Every function, class field initializer and static block starts a new, reachable path.
//
// no-unreachable reports runs of consecutive unreachable statements once, at the first, as
// ESLint's rule does; a reachable statement visited in between (such as a function body) ends a
// run. no-fallthrough reports the case after one whose end is reachable, unless a comment
// matching /falls?\s?through/iu (and not a directive) precedes it. array-callback-return, with
// neostandard's options, reports a callback of an array method (not forEach) whose block body can
// reach its end, and every return without a value in one.

import ts from 'typescript';

const FALLTHROUGH = /falls?\s?through/iu;
const DIRECTIVE = /^(?:eslint(?:-env|-enable|-disable(?:(?:-next)?-line)?)?|exported|globals?)(?:\s|$)/u;

/** @param {string|undefined} value a comment's text */
const isFallthroughComment = value => value !== undefined && FALLTHROUGH.test(value) && !DIRECTIVE.test(value.trim());

/** @typedef {{ kind: 'loop'|'switch'|'label', labels: Set<string>, loopKind?: ts.SyntaxKind, broken: boolean, continued: boolean }} BreakContext */
/** @typedef {{ position: 'try'|'catch'|'finally', hasFinalizer: boolean, thrown: boolean, thrownReach: boolean, returned: boolean, returnedReach: boolean }} TryContext */
/** @typedef {{ breaks: BreakContext[], tries: TryContext[], callback?: string|undefined, fn?: ts.FunctionExpression|ts.ArrowFunction|undefined }} CodePath callback: the array method a callback is passed to, fn: that callback */
/** @typedef {{ at: number, atEnd: boolean, fn: ts.FunctionExpression|ts.ArrowFunction, method: string }} Callback a report: at the end (head) or at a return without a value */

const TARGET_METHODS = /^(?:every|filter|find(?:Last)?(?:Index)?|flatMap|forEach|map|reduce(?:Right)?|some|sort|toSorted)$/u;

/**
 * @param {ts.Node} node
 * @returns {ts.Node}
 */
const unparenthesized = node => {
  let current = node;
  while (ts.isParenthesizedExpression(current)) current = current.expression;
  return current;
};

/**
 * ESLint's getStaticPropertyName for a member access: the property's name, if it is static.
 *
 * @param {ts.Node} node
 * @returns {string|undefined}
 */
function staticPropertyName (node) {
  if (ts.isPropertyAccessExpression(node)) return ts.isIdentifier(node.name) ? node.name.text : undefined;
  if (ts.isElementAccessExpression(node)) {
    const argument = unparenthesized(node.argumentExpression);
    if (ts.isStringLiteral(argument) || ts.isNoSubstitutionTemplateLiteral(argument) || ts.isNumericLiteral(argument)) return argument.text;
  }
}

/**
 * @param {ts.Node} callee
 * @param {RegExp|string|undefined} objectName
 * @param {RegExp|string} propertyName
 * @returns {boolean} ESLint's isSpecificMemberAccess
 */
function isMemberAccess (callee, objectName, propertyName) {
  const node = unparenthesized(callee);
  if (!ts.isPropertyAccessExpression(node) && !ts.isElementAccessExpression(node)) return false;
  if (objectName !== undefined) {
    const object = unparenthesized(node.expression);
    if (!ts.isIdentifier(object) || !(typeof objectName === 'string' ? object.text === objectName : objectName.test(object.text))) return false;
  }
  const name = staticPropertyName(node);
  return name !== undefined && (typeof propertyName === 'string' ? name === propertyName : propertyName.test(name));
}

/**
 * array-callback-return's getArrayMethodName, on TypeScript's tree (whose parentheses ESTree does
 * not have): the array method a function is a callback of, if any.
 *
 * @param {ts.FunctionExpression|ts.ArrowFunction} node
 * @returns {string|undefined}
 */
function arrayMethodName (node) {
  if (ts.isFunctionExpression(node) && node.asteriskToken) return;
  const isAsync = node.modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.AsyncKeyword);
  /** @type {ts.Node} */
  let current = node;
  for (;;) {
    let parent = current.parent;
    while (parent && ts.isParenthesizedExpression(parent)) {
      current = parent;
      parent = parent.parent;
    }
    if (!parent) return;
    if (ts.isBinaryExpression(parent) && [ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(parent.operatorToken.kind)) {
      current = parent;
      continue;
    }
    if (ts.isConditionalExpression(parent)) {
      current = parent;
      continue;
    }
    if (ts.isReturnStatement(parent)) {
      // The callback is returned by an IIFE: look where the IIFE's value goes.
      /** @type {ts.Node|undefined} */
      let fn = parent.parent;
      while (fn && !ts.isFunctionLike(fn)) fn = fn.parent;
      if (!fn) return;
      let call = fn.parent;
      let callee = /** @type {ts.Node} */ (fn);
      while (call && ts.isParenthesizedExpression(call)) {
        callee = call;
        call = call.parent;
      }
      if (!call || !ts.isCallExpression(call) || call.expression !== callee) return;
      current = call;
      continue;
    }
    if (ts.isCallExpression(parent)) {
      const callee = parent.expression;
      const [first, second] = parent.arguments;
      if (!isAsync) {
        if (second === current && isMemberAccess(callee, /Array$/u, 'from')) return 'from';
        if (first === current && isMemberAccess(callee, undefined, TARGET_METHODS)) return staticPropertyName(unparenthesized(callee));
      }
      if (second === current && isMemberAccess(callee, 'Array', 'fromAsync')) return 'fromAsync';
      return;
    }
    return;
  }
}

/**
 * @param {ts.Expression} node
 * @returns {boolean|undefined} the value of a literal test, as ESLint's getBooleanValueIfSimpleConstant
 */
function literalValue (node) {
  let current = node;
  while (ts.isParenthesizedExpression(current)) current = current.expression;
  switch (current.kind) {
    case ts.SyntaxKind.TrueKeyword: return true;
    case ts.SyntaxKind.FalseKeyword: return false;
    case ts.SyntaxKind.NullKeyword: return false;
    case ts.SyntaxKind.RegularExpressionLiteral: return true;
    case ts.SyntaxKind.StringLiteral: return /** @type {ts.StringLiteral} */ (current).text !== '';
    case ts.SyntaxKind.NumericLiteral: return Number(/** @type {ts.NumericLiteral} */ (current).text) !== 0;
    case ts.SyntaxKind.BigIntLiteral: return !/^0+n$/.test(/** @type {ts.BigIntLiteral} */ (current).text.replaceAll('_', ''));
    default:
  }
}

/**
 * ESLint's isIdentifierReference, on TypeScript's tree: whether an identifier is a point that can
 * throw. Declared names, labels, property keys and import names are not.
 *
 * @param {ts.Identifier} node
 * @returns {boolean}
 */
function isReference (node) {
  const { parent } = node;
  if (!parent) return true;
  if (ts.isVariableDeclaration(parent) || ts.isFunctionDeclaration(parent) || ts.isFunctionExpression(parent) || ts.isClassDeclaration(parent) || ts.isClassExpression(parent)) return parent.name !== node;
  if (ts.isLabeledStatement(parent) || ts.isBreakOrContinueStatement(parent) || ts.isImportClause(parent) || ts.isImportSpecifier(parent) || ts.isNamespaceImport(parent)) return false;
  if (ts.isPropertyAssignment(parent) || ts.isMethodDeclaration(parent) || ts.isGetAccessorDeclaration(parent) || ts.isSetAccessorDeclaration(parent) || ts.isPropertyDeclaration(parent)) return parent.name !== node;
  if (ts.isBindingElement(parent)) {
    if ((parent.propertyName === node) || parent.dotDotDotToken) return false;
    // ESTree: a plain array-pattern element has ArrayPattern as parent (not a reference); with a
    // default it is an AssignmentPattern's left (a reference); in an object pattern it is a
    // Property's value or shorthand (a reference).
    if (ts.isArrayBindingPattern(parent.parent) && !parent.initializer) return false;
    return true;
  }
  return !ts.isParameter(parent) || !parent.dotDotDotToken;
}

/**
 * @param {string} text
 * @param {number} position
 * @returns {string|undefined} the value of the last comment in the trivia at position
 */
function lastCommentAt (text, position) {
  // TypeScript splits trivia into comments on the previous token's line (trailing) and after.
  const comment = [...(ts.getTrailingCommentRanges(text, position) ?? []), ...(ts.getLeadingCommentRanges(text, position) ?? [])].at(-1);
  if (!comment) return;
  const raw = text.slice(comment.pos, comment.end);
  return comment.kind === ts.SyntaxKind.SingleLineCommentTrivia ? raw.slice(2) : raw.slice(2, -2);
}

/**
 * no-fallthrough's getFallthroughComment: a fall-through comment at the end of the falling case's
 * only block, or right before the next case.
 *
 * @param {ts.SourceFile} source
 * @param {ts.CaseOrDefaultClause} clause the case that falls through
 * @param {ts.CaseOrDefaultClause} next
 * @returns {boolean}
 */
export function hasFallthroughComment (source, clause, next) {
  const only = clause.statements.length === 1 ? clause.statements[0] : undefined;
  if (only && ts.isBlock(only)) {
    const beforeBrace = only.statements.length > 0 ? only.statements.at(-1)?.getEnd() ?? only.getStart(source) + 1 : only.getStart(source) + 1;
    if (isFallthroughComment(lastCommentAt(source.text, beforeBrace))) return true;
  }
  return isFallthroughComment(lastCommentAt(source.text, next.pos));
}

/**
 * @param {ts.SourceFile} source
 * @returns {{ unreachable: number[], fallthrough: number[], callbacks: Callback[] }} positions ESLint reports at
 */
export function analyze (source) {
  /** @type {number[]} */
  const unreachable = [];
  /** @type {number[]} */
  const fallthrough = [];
  /** @type {Callback[]} array-callback-return */
  const callbacks = [];

  let reachable = true;
  /** @type {CodePath} */
  let codePath = { breaks: [], tries: [] };

  // no-unreachable's ConsecutiveRange.
  /** @type {{ start: number, end: number }|undefined} */
  let range;
  /**
   * @param {ts.Node} [node]
   * @param {boolean} [forced] report whatever the path (instance fields of a derived class whose constructor never calls super)
   */
  const reportIfUnreachable = (node, forced = false) => {
    /** @type {ts.Node|undefined} */
    let next;
    if (node && (forced || !reachable)) {
      const start = node.getStart(source);
      const end = node.getEnd();
      if (!range) {
        range = { end, start };
        return;
      }
      if (start >= range.start && end <= range.end) return;
      // The token before the node ends where the node's leading trivia starts.
      if (node.pos > range.start && node.pos <= range.end) {
        range.end = end;
        return;
      }
      next = node;
    }
    if (range) unreachable.push(range.start);
    range = next ? { end: next.getEnd(), start: next.getStart(source) } : undefined;
  };

  const throwContext = () => codePath.tries.findLast(context => context.position === 'try' || (context.hasFinalizer && context.position === 'catch'));
  const returnContext = () => codePath.tries.findLast(context => context.hasFinalizer && context.position !== 'finally');
  const throwable = () => {
    if (!reachable) return;
    const context = throwContext();
    if (!context) {
      return;
    }

    context.thrown = true;
    context.thrownReach = true;
  };

  /**
   * A new code path: a function, a class field initializer or a static block.
   *
   * @param {() => void} walk
   * @param {string} [callback] the array method this function is a callback of
   * @param {ts.FunctionExpression|ts.ArrowFunction} [fn] that function
   */
  const inNewPath = (walk, callback, fn) => {
    const saved = { codePath, reachable };
    codePath = { breaks: [], callback, fn, tries: [] };
    reachable = true;
    walk();
    ({ codePath, reachable } = saved);
  };

  /** @type {Array<{ hasSuperCall: boolean }>} */
  const constructors = [];

  /**
   * Expressions do not change reachability here; they can throw, and they can hold new paths.
   *
   * @param {ts.Node|undefined} node
   */
  const expression = node => {
    if (!node) return;
    if (ts.isFunctionLike(node) && !ts.isClassStaticBlockDeclaration(node)) {
      functionLike(/** @type {ts.SignatureDeclaration} */ (node));
      return;
    }
    if (ts.isClassLike(node)) {
      classLike(node);
      return;
    }
    if (ts.isIdentifier(node)) {
      if (isReference(node)) throwable();
      return;
    }
    if (ts.isCallExpression(node) || ts.isNewExpression(node) || ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
      throwable();
      if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.SuperKeyword && constructors.length) {
        const current = constructors.at(-1);
        if (current) current.hasSuperCall = true;
      }
    }
    if (ts.isYieldExpression(node)) {
      ts.forEachChild(node, expression);
      if (reachable) {
        const returns = returnContext();
        if (returns) {
          returns.returned = true;
          returns.returnedReach = true;
        }
        const throws = throwContext();
        if (throws) {
          throws.thrown = true;
          throws.thrownReach = true;
        }
      }
      return;
    }
    ts.forEachChild(node, expression);
  };

  /** @param {ts.SignatureDeclaration} node */
  const functionLike = node => {
    // The name, computed or not, is evaluated in the enclosing path.
    if (node.name && ts.isComputedPropertyName(node.name)) expression(node.name.expression);
    const isConstructor = ts.isConstructorDeclaration(node);
    if (isConstructor) constructors.push({ hasSuperCall: false });
    const callback = ts.isFunctionExpression(node) || ts.isArrowFunction(node) ? arrayMethodName(node) : undefined;
    inNewPath(() => {
      for (const parameter of node.parameters) expression(parameter);
      const body = /** @type {ts.FunctionLikeDeclaration} */ (node).body;
      if (body && ts.isBlock(body)) {
        statement(body);
        // array-callback-return (checkForEach off): a block body whose end is reachable.
        if (callback && callback !== 'forEach' && reachable) {
          const head = ts.isArrowFunction(node) ? node.equalsGreaterThanToken : node;
          callbacks.push({ at: head.getStart(source), atEnd: true, fn: /** @type {ts.FunctionExpression|ts.ArrowFunction} */ (node), method: callback });
        }
      } else {
        expression(body);
      }
    }, callback, callback ? /** @type {ts.FunctionExpression|ts.ArrowFunction} */ (node) : undefined);
    if (isConstructor) {
      const info = constructors.pop();
      const constructor = /** @type {ts.ConstructorDeclaration} */ (node);
      const owner = constructor.parent;
      const derived = owner.heritageClauses?.some(clause => clause.token === ts.SyntaxKind.ExtendsKeyword);
      if (constructor.body && derived && !info?.hasSuperCall) {
        for (const member of owner.members) {
          if (ts.isPropertyDeclaration(member) && !member.modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.StaticKeyword)) reportIfUnreachable(member, true);
        }
      }
    }
  };

  /** @param {ts.ClassLikeDeclaration} node */
  const classLike = node => {
    for (const clause of node.heritageClauses ?? []) for (const type of clause.types) expression(type.expression);
    for (const member of node.members) {
      if (ts.isClassStaticBlockDeclaration(member)) {
        // ESTree's StaticBlock holds a statement list, not a BlockStatement: not reported itself.
        inNewPath(() => { for (const inner of member.body.statements) statement(inner); });
      } else if (ts.isPropertyDeclaration(member)) {
        if (ts.isComputedPropertyName(member.name)) expression(member.name.expression);
        if (member.initializer) inNewPath(() => expression(member.initializer));
      } else if (ts.isFunctionLike(member)) {
        functionLike(member);
      }
    }
  };

  /**
   * @param {ts.Node} node a loop, switch or labeled block's body
   * @param {BreakContext} context
   */
  const withBreaks = (node, context) => {
    codePath.breaks.push(context);
    statement(node);
    codePath.breaks.pop();
  };

  /**
   * @param {ts.Node} node
   * @param {Set<string>} labels the labels directly on this statement
   */
  const loop = (node, labels) => {
    const entry = reachable;
    /** @type {BreakContext} */
    const context = { broken: false, continued: false, kind: 'loop', labels, loopKind: node.kind };
    if (ts.isWhileStatement(node)) {
      expression(node.expression);
      withBreaks(node.statement, context);
      const truthy = literalValue(node.expression) === true;
      reachable = (entry && !truthy) || context.broken;
    } else if (ts.isDoStatement(node)) {
      withBreaks(node.statement, context);
      const testReached = reachable || context.continued;
      reachable = testReached;
      expression(node.expression);
      const truthy = literalValue(node.expression) === true;
      reachable = (testReached && !truthy) || context.broken;
    } else if (ts.isForStatement(node)) {
      if (node.initializer) {
        if (ts.isVariableDeclarationList(node.initializer)) declarationList(node.initializer);
        else expression(node.initializer);
      }
      expression(node.condition);
      expression(node.incrementor);
      withBreaks(node.statement, context);
      const infinite = !node.condition || literalValue(node.condition) === true;
      reachable = (entry && !infinite) || context.broken;
    } else {
      const forIn = /** @type {ts.ForInStatement|ts.ForOfStatement} */ (node);
      if (ts.isVariableDeclarationList(forIn.initializer)) declarationList(forIn.initializer);
      else expression(forIn.initializer);
      expression(forIn.expression);
      withBreaks(forIn.statement, context);
      reachable = entry || context.broken || context.continued;
    }
  };

  /**
   * An ESTree VariableDeclaration: the statement in a block, the list in a for head.
   *
   * @param {ts.VariableDeclarationList} list
   * @param {ts.Node} [reported] the node whose range ESLint reports, with its semicolon
   */
  const declarationList = (list, reported = list) => {
    const isVar = !(list.flags & (ts.NodeFlags.Let | ts.NodeFlags.Const | ts.NodeFlags.Using | ts.NodeFlags.AwaitUsing));
    if (!isVar || list.declarations.some(declaration => declaration.initializer)) reportIfUnreachable(reported);
    for (const declaration of list.declarations) {
      expression(declaration.name);
      expression(declaration.initializer);
    }
  };

  /**
   * @param {ts.SwitchStatement} node
   * @param {Set<string>} labels
   */
  const switchStatement = (node, labels) => {
    expression(node.expression);
    const entry = reachable;
    /** @type {BreakContext} */
    const context = { broken: false, continued: false, kind: 'switch', labels };
    codePath.breaks.push(context);
    const { clauses } = node.caseBlock;
    let hasDefault = false;
    /** @type {{ clause: ts.CaseOrDefaultClause, isFallthrough: boolean }|undefined} */
    let previous;
    for (const [index, clause] of clauses.entries()) {
      if (previous && previous.isFallthrough && !hasFallthroughComment(source, previous.clause, clause)) fallthrough.push(clause.getStart(source));
      previous = undefined;
      if (ts.isDefaultClause(clause)) hasDefault = true;
      reachable = entry || reachable;
      if (ts.isCaseClause(clause)) expression(clause.expression);
      for (const inner of clause.statements) statement(inner);
      const last = index === clauses.length - 1;
      const next = last ? node.caseBlock.getEnd() - 1 : clauses[index + 1]?.getStart(source) ?? clause.getEnd();
      const blankLines = source.getLineAndCharacterOfPosition(next).line > source.getLineAndCharacterOfPosition(clause.getEnd()).line + 1;
      previous = { clause, isFallthrough: reachable && (clause.statements.length > 0 || blankLines) && !last };
    }
    codePath.breaks.pop();
    const lastEnd = clauses.length > 0 && reachable;
    reachable = context.broken || lastEnd || (entry && !hasDefault);
  };

  /** @param {ts.TryStatement} node */
  const tryStatement = node => {
    /** @type {TryContext} */
    const context = {
      hasFinalizer: Boolean(node.finallyBlock), position: 'try', returned: false, returnedReach: false, thrown: false, thrownReach: false,
    };
    codePath.tries.push(context);
    statement(node.tryBlock);
    const tryEnd = reachable;
    let catchEnd = false;
    if (node.catchClause) {
      // The thrown paths and the end of the try enter the catch.
      reachable = context.thrownReach || tryEnd;
      context.position = 'catch';
      context.thrown = false;
      context.thrownReach = false;
      if (node.catchClause.variableDeclaration) expression(node.catchClause.variableDeclaration.name);
      statement(node.catchClause.block);
      catchEnd = reachable;
    }
    if (!node.finallyBlock) {
      codePath.tries.pop();
      reachable = tryEnd || catchEnd;
      return;
    }
    const normal = tryEnd || catchEnd;
    const leaving = context.returned || context.thrown;
    context.position = 'finally';
    reachable = normal || context.returnedReach || context.thrownReach;
    statement(node.finallyBlock);
    const finallyEnd = reachable;
    codePath.tries.pop();
    if (leaving) {
      if (context.returned) {
        const outer = returnContext();
        if (outer) {
          outer.returned = true;
          outer.returnedReach ||= finallyEnd;
        }
      }
      if (context.thrown) {
        const outer = throwContext();
        if (outer) {
          outer.thrown = true;
          outer.thrownReach ||= finallyEnd;
        }
      }
    }
    reachable = normal && finallyEnd;
  };

  /**
   * @param {string|undefined} label
   * @param {boolean} isContinue
   * @returns {BreakContext|undefined}
   */
  const jumpTarget = (label, isContinue) => {
    for (let index = codePath.breaks.length - 1; index >= 0; index -= 1) {
      const context = codePath.breaks[index];
      if (!context) continue;
      if (label === undefined ? (isContinue ? context.kind === 'loop' : context.kind !== 'label') : context.labels.has(label)) return context;
    }
  };

  /**
   * @param {ts.Node} node
   * @param {Set<string>} [labels] labels collected from enclosing labeled statements
   */
  const statement = (node, labels = new Set()) => {
    switch (node.kind) {
      case ts.SyntaxKind.Block:
        reportIfUnreachable(node);
        for (const inner of /** @type {ts.Block} */ (node).statements) statement(inner);
        return;
      case ts.SyntaxKind.VariableStatement: {
        const variable = /** @type {ts.VariableStatement} */ (node);
        const exported = variable.modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.ExportKeyword);
        if (exported) reportIfUnreachable(node);
        declarationList(variable.declarationList, node);
        return;
      }
      case ts.SyntaxKind.FunctionDeclaration: {
        const fn = /** @type {ts.FunctionDeclaration} */ (node);
        if (fn.modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.ExportKeyword)) reportIfUnreachable(node);
        functionLike(fn);
        return;
      }
      case ts.SyntaxKind.ClassDeclaration:
        reportIfUnreachable(node);
        classLike(/** @type {ts.ClassDeclaration} */ (node));
        return;
      case ts.SyntaxKind.ImportDeclaration:
      case ts.SyntaxKind.EmptyStatement:
        return;
      case ts.SyntaxKind.ExportDeclaration:
      case ts.SyntaxKind.ExportAssignment:
      case ts.SyntaxKind.ExpressionStatement:
      case ts.SyntaxKind.DebuggerStatement:
      case ts.SyntaxKind.WithStatement:
        reportIfUnreachable(node);
        if (ts.isWithStatement(node)) {
          expression(node.expression);
          statement(node.statement);
        } else {
          ts.forEachChild(node, expression);
        }
        return;
      case ts.SyntaxKind.ReturnStatement:
      case ts.SyntaxKind.ThrowStatement:
        reportIfUnreachable(node);
        // array-callback-return (allowImplicit off): a return without a value, reachable or not.
        if (ts.isReturnStatement(node) && !node.expression && codePath.callback && codePath.callback !== 'forEach' && codePath.fn) callbacks.push({ at: node.getStart(source), atEnd: false, fn: codePath.fn, method: codePath.callback });
        expression(/** @type {ts.ReturnStatement|ts.ThrowStatement} */ (node).expression);
        if (reachable) {
          const isReturn = ts.isReturnStatement(node);
          const context = isReturn ? returnContext() : throwContext();
          if (context && isReturn) {
            context.returned = true;
            context.returnedReach = true;
          } else if (context) {
            context.thrown = true;
            context.thrownReach = true;
          }
        }
        reachable = false;
        return;
      case ts.SyntaxKind.BreakStatement:
      case ts.SyntaxKind.ContinueStatement: {
        reportIfUnreachable(node);
        const jump = /** @type {ts.BreakOrContinueStatement} */ (node);
        const isContinue = ts.isContinueStatement(jump);
        const target = jumpTarget(jump.label?.text, isContinue);
        if (reachable && target) {
          if (isContinue) {
            target.continued = true;
            // Continuing a for-in or for-of loop can leave it.
            if (target.loopKind === ts.SyntaxKind.ForInStatement || target.loopKind === ts.SyntaxKind.ForOfStatement) target.broken = true;
          } else {
            target.broken = true;
          }
        }
        reachable = false;
        return;
      }
      case ts.SyntaxKind.IfStatement: {
        reportIfUnreachable(node);
        const branch = /** @type {ts.IfStatement} */ (node);
        expression(branch.expression);
        const entry = reachable;
        statement(branch.thenStatement);
        const thenEnd = reachable;
        reachable = entry;
        if (branch.elseStatement) statement(branch.elseStatement);
        reachable = thenEnd || reachable;
        return;
      }
      case ts.SyntaxKind.LabeledStatement: {
        reportIfUnreachable(node);
        const labeled = /** @type {ts.LabeledStatement} */ (node);
        const all = new Set([...labels, labeled.label.text]);
        const body = labeled.statement;
        if (ts.isIterationStatement(body, false) || ts.isSwitchStatement(body) || ts.isLabeledStatement(body)) {
          statement(body, all);
          return;
        }
        /** @type {BreakContext} */
        const context = { broken: false, continued: false, kind: 'label', labels: all };
        withBreaks(body, context);
        reachable ||= context.broken;
        return;
      }
      case ts.SyntaxKind.WhileStatement:
      case ts.SyntaxKind.DoStatement:
      case ts.SyntaxKind.ForStatement:
      case ts.SyntaxKind.ForInStatement:
      case ts.SyntaxKind.ForOfStatement:
        reportIfUnreachable(node);
        loop(node, labels);
        return;
      case ts.SyntaxKind.SwitchStatement:
        reportIfUnreachable(node);
        switchStatement(/** @type {ts.SwitchStatement} */ (node), labels);
        return;
      case ts.SyntaxKind.TryStatement:
        reportIfUnreachable(node);
        tryStatement(/** @type {ts.TryStatement} */ (node));
        return;
      default:
        // Anything else (TypeScript-only declarations) is not a JavaScript statement ESLint reports.
        ts.forEachChild(node, expression);
    }
  };

  for (const inner of source.statements) statement(inner);
  reportIfUnreachable();
  return { callbacks, fallthrough, unreachable };
}

/**
 * ESLint's getFunctionNameWithKind, for a callback: `[async] [arrow] function ['name']`.
 *
 * @param {ts.FunctionExpression|ts.ArrowFunction} fn
 * @returns {string}
 */
const functionName = (fn) => {
  const tokens = [];
  if (fn.modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.AsyncKeyword)) tokens.push('async');
  if (ts.isFunctionExpression(fn) && fn.asteriskToken) tokens.push('generator');
  if (ts.isArrowFunction(fn)) tokens.push('arrow');
  tokens.push('function');
  if (ts.isFunctionExpression(fn) && fn.name) tokens.push(`'${fn.name.text}'`);
  return tokens.join(' ');
};

/**
 * Whether a function has a return statement of its own, reachable or not (ESLint's hasReturn).
 *
 * @param {ts.FunctionExpression|ts.ArrowFunction} fn
 * @returns {boolean}
 */
const hasReturn = (fn) => {
  let found = false;
  const visit = (/** @type {ts.Node} */ node) => {
    if (found || (ts.isFunctionLike(node) && node !== fn) || ts.isClassStaticBlockDeclaration(node) || ts.isPropertyDeclaration(node)) return;
    if (ts.isReturnStatement(node)) found = true;
    else ts.forEachChild(node, visit);
  };
  ts.forEachChild(fn, visit);
  return found;
};

/** @param {string} method */
const fullMethodName = method => (['from', 'fromAsync', 'of', 'isArray'].includes(method) ? `Array.${method}` : `Array.prototype.${method}`);

/**
 * The findings of the flow rules, with ESLint's messages.
 *
 * @param {ts.SourceFile} source
 * @param {string[]} rules
 * @returns {Array<{ at: number, rule: string, message: string }>}
 */
export function flowFindings (source, rules) {
  const { callbacks, fallthrough, unreachable } = analyze(source);
  /** @type {Array<{ at: number, rule: string, message: string }>} */
  const found = [];
  if (rules.includes('no-unreachable')) for (const at of unreachable) found.push({ at, message: 'Unreachable code.', rule: 'no-unreachable' });
  if (rules.includes('no-fallthrough')) {
    for (const at of fallthrough) {
      const clause = /** @type {ts.Node} */ (findClause(source, at));
      found.push({ at, message: `Expected a 'break' statement before '${ts.isDefaultClause(clause) ? 'default' : 'case'}'.`, rule: 'no-fallthrough' });
    }
  }
  if (rules.includes('array-callback-return')) {
    for (const { at, atEnd, fn, method } of callbacks) {
      const name = functionName(fn);
      const message = atEnd && hasReturn(fn)
        ? `${fullMethodName(method)}() expects a value to be returned at the end of ${name}.`
        : `${fullMethodName(method)}() expects a return value from ${name}.`;
      found.push({ at, message, rule: 'array-callback-return' });
    }
  }
  return found;
}

/**
 * @param {ts.SourceFile} source
 * @param {number} at
 * @returns {ts.CaseOrDefaultClause|undefined} the clause that starts at a position
 */
function findClause (source, at) {
  /** @type {ts.CaseOrDefaultClause|undefined} */
  let found;
  const visit = (/** @type {ts.Node} */ node) => {
    if (found || at < node.pos || at >= node.end) return;
    if ((ts.isCaseClause(node) || ts.isDefaultClause(node)) && node.getStart(source) === at) found = node;
    else ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}
