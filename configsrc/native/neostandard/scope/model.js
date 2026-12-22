// A small scope model over TypeScript's parser (createSourceFile only: no program, no type
// checker, no lib globals). It records what the rules in rules.js need and nothing more:
// scopes, the variables declared in each, and every identifier reference with whether it
// reads, writes or initializes. Its shape follows eslint-scope's, because the rules mirror
// ESLint's. The parameter-default resolution rule is ported from eslint-scope
// (BSD-2-Clause, Copyright JS Foundation and other contributors; NOTICE.md); eslint-scope is not
// imported. Measured exact against ESLint in native/tools/scope-evidence.js (ADR 0024).

import ts from 'typescript';

/** @typedef {'module'|'function'|'function-name'|'block'|'for'|'switch'|'catch'|'class'|'class-field'|'static-block'|'with'} ScopeKind */
/** @typedef {'var'|'let'|'const'|'function'|'class'|'parameter'|'catch'|'import'} DefKind */

export class Scope {
  /**
   * @param {ScopeKind} kind
   * @param {ts.Node} node
   * @param {Scope|undefined} parent
   */
  constructor (kind, node, parent) {
    this.kind = kind;
    this.node = node;
    this.parent = parent;
    /** @type {Map<string, Variable>} */
    this.variables = new Map();
    /** @type {Reference[]} references made in this scope */
    this.references = [];
    /** @type {Reference[]} references made in this scope or below that resolve above it, or not at all */
    this.through = [];
  }

  /** @returns {Scope} the scope a `var` declared here belongs to */
  get variableScope () {
    return ['module', 'function', 'static-block', 'class-field'].includes(this.kind) || !this.parent ? this : this.parent.variableScope;
  }
}

export class Variable {
  /**
   * @param {string} name
   * @param {Scope} scope
   */
  constructor (name, scope) {
    this.name = name;
    this.scope = scope;
    /** @type {Array<{ kind: DefKind, name: ts.Identifier, node: ts.Node }>} */
    this.defs = [];
    /** @type {Reference[]} in source order */
    this.references = [];
  }
}

export class Reference {
  /**
   * @param {ts.Identifier} identifier
   * @param {Scope} from
   * @param {{ init?: boolean, read?: boolean, write?: boolean }} flags
   */
  constructor (identifier, from, { init = false, read = false, write = false }) {
    this.identifier = identifier;
    this.from = from;
    this.init = init;
    this.read = read;
    this.write = write;
    /** @type {Variable|undefined} */
    this.resolved = undefined;
  }
}

const COMPOUND_ASSIGNMENT = new Set([
  ts.SyntaxKind.PlusEqualsToken, ts.SyntaxKind.MinusEqualsToken, ts.SyntaxKind.AsteriskEqualsToken,
  ts.SyntaxKind.AsteriskAsteriskEqualsToken, ts.SyntaxKind.SlashEqualsToken, ts.SyntaxKind.PercentEqualsToken,
  ts.SyntaxKind.LessThanLessThanEqualsToken, ts.SyntaxKind.GreaterThanGreaterThanEqualsToken,
  ts.SyntaxKind.GreaterThanGreaterThanGreaterThanEqualsToken, ts.SyntaxKind.AmpersandEqualsToken,
  ts.SyntaxKind.BarEqualsToken, ts.SyntaxKind.CaretEqualsToken, ts.SyntaxKind.AmpersandAmpersandEqualsToken,
  ts.SyntaxKind.BarBarEqualsToken, ts.SyntaxKind.QuestionQuestionEqualsToken,
]);

/**
 * @param {ts.Node} node
 * @returns {boolean}
 */
const isFunctionLike = node => ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isArrowFunction(node) ||
  ts.isMethodDeclaration(node) || ts.isConstructorDeclaration(node) || ts.isGetAccessorDeclaration(node) || ts.isSetAccessorDeclaration(node);

/**
 * @param {ts.Node} node
 * @returns {node is ts.BinaryExpression}
 */
export const isAssignment = node => ts.isBinaryExpression(node) &&
  (node.operatorToken.kind === ts.SyntaxKind.EqualsToken || COMPOUND_ASSIGNMENT.has(node.operatorToken.kind));

/**
 * @param {ts.Node} node
 * @returns {ts.Node}
 */
export const skipParentheses = node => (ts.isParenthesizedExpression(node) ? skipParentheses(node.expression) : node);

/**
 * A parameter default cannot see a variable declared only in the function body: such a
 * reference resolves further out (eslint-scope's FunctionScope.__isValidResolution).
 *
 * @param {Scope} scope
 * @param {Reference} ref
 * @returns {boolean}
 */
const resolvesIn = (scope, ref) => {
  const variable = scope.variables.get(ref.identifier.text);
  if (!variable) return false;
  const body = scope.kind === 'function' ? /** @type {{ body?: ts.Node }} */ (scope.node).body : undefined;
  if (!body) return true;
  const bodyStart = body.getStart();
  return !(ref.identifier.getStart() < bodyStart && variable.defs.every(def => def.name.getStart() >= bodyStart));
};

/**
 * Analyses one file.
 *
 * @param {ts.SourceFile} source
 * @returns {{ module: Scope, scopes: Scope[], variables: Variable[] }}
 */
export function analyze (source) {
  /** @type {Scope[]} */
  const scopes = [];
  /** @type {Variable[]} */
  const variables = [];
  /** @type {Reference[]} */
  const references = [];

  /**
   * @param {ScopeKind} kind
   * @param {ts.Node} node
   * @param {Scope|undefined} parent
   */
  const nest = (kind, node, parent) => {
    const scope = new Scope(kind, node, parent);
    scopes.push(scope);
    return scope;
  };

  /**
   * @param {Scope} scope
   * @param {ts.Identifier} name
   * @param {DefKind} kind
   * @param {ts.Node} node
   */
  const define = (scope, name, kind, node) => {
    let variable = scope.variables.get(name.text);
    if (!variable) {
      variable = new Variable(name.text, scope);
      scope.variables.set(name.text, variable);
      variables.push(variable);
    }
    variable.defs.push({ kind, name, node });
  };

  /**
   * @param {ts.Identifier} identifier
   * @param {Scope} from
   * @param {{ init?: boolean, read?: boolean, write?: boolean }} flags
   */
  const reference = (identifier, from, flags) => {
    const ref = new Reference(identifier, from, flags);
    from.references.push(ref);
    references.push(ref);
  };

  /**
   * Declares every name bound by a binding name or pattern.
   *
   * @param {ts.BindingName} name
   * @param {(identifier: ts.Identifier) => void} onName
   * @param {(node: ts.Node) => void} onExpression defaults and computed keys, evaluated as reads
   */
  const forEachBound = (name, onName, onExpression) => {
    if (ts.isIdentifier(name)) {
      onName(name);
      return;
    }
    for (const element of name.elements) {
      if (ts.isOmittedExpression(element)) continue;
      if (element.propertyName && ts.isComputedPropertyName(element.propertyName)) onExpression(element.propertyName.expression);
      forEachBound(element.name, onName, onExpression);
      if (element.initializer) onExpression(element.initializer);
    }
  };

  /**
   * Visits an assignment target, recording the identifiers it writes.
   *
   * @param {ts.Node} target
   * @param {Scope} scope
   * @param {{ read?: boolean, write?: boolean }} flags
   */
  const visitTarget = (target, scope, flags) => {
    const node = skipParentheses(target);
    if (ts.isIdentifier(node)) {
      reference(node, scope, flags);
    } else if (ts.isArrayLiteralExpression(node)) {
      for (const element of node.elements) {
        if (ts.isSpreadElement(element)) visitTarget(element.expression, scope, flags);
        else if (ts.isBinaryExpression(element) && element.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
          visitTarget(element.left, scope, flags);
          visit(element.right, scope);
        } else if (!ts.isOmittedExpression(element)) visitTarget(element, scope, flags);
      }
    } else if (ts.isObjectLiteralExpression(node)) {
      for (const property of node.properties) {
        if (ts.isShorthandPropertyAssignment(property)) {
          reference(property.name, scope, flags);
          if (property.objectAssignmentInitializer) visit(property.objectAssignmentInitializer, scope);
        } else if (ts.isPropertyAssignment(property)) {
          if (ts.isComputedPropertyName(property.name)) visit(property.name.expression, scope);
          const value = skipParentheses(property.initializer);
          if (ts.isBinaryExpression(value) && value.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
            visitTarget(value.left, scope, flags);
            visit(value.right, scope);
          } else visitTarget(value, scope, flags);
        } else if (ts.isSpreadAssignment(property)) visitTarget(property.expression, scope, flags);
      }
    } else {
      // A member expression (or anything else): its parts are read.
      visit(node, scope);
    }
  };

  /**
   * @param {ts.VariableDeclarationList} list
   * @param {Scope} scope
   * @param {boolean} assigned whether every declaration is written by a for-in/for-of loop
   */
  const visitDeclarationList = (list, scope, assigned) => {
    /** @type {DefKind} */

    // `using` and `await using` bind constants, block-scoped, as `const` does (ESLint's no-const-assign).
    const kind = list.flags & ts.NodeFlags.Let ? 'let' : (list.flags & (ts.NodeFlags.Const | ts.NodeFlags.Using) ? 'const' : 'var');
    const target = kind === 'var' ? scope.variableScope : scope;
    for (const declaration of list.declarations) {
      const write = assigned || declaration.initializer !== undefined;
      forEachBound(declaration.name, identifier => {
        define(target, identifier, kind, declaration);
        if (write) reference(identifier, scope, { init: true, write: true });
      }, node => visit(node, scope));
      if (declaration.initializer) visit(declaration.initializer, scope);
    }
  };

  /**
   * @param {ts.SignatureDeclaration & { body?: ts.Node | undefined }} node
   * @param {Scope} outer
   */
  const visitFunction = (node, outer) => {
    let scope = outer;
    if (node.name && ts.isComputedPropertyName(node.name)) visit(node.name.expression, outer);
    if (ts.isFunctionExpression(node) && node.name) {
      scope = nest('function-name', node, outer);
      define(scope, node.name, 'function', node);
    }
    const inner = nest('function', node, scope);
    for (const parameter of node.parameters) {
      forEachBound(parameter.name, identifier => {
        define(inner, identifier, 'parameter', parameter);
        if (parameter.initializer) reference(identifier, inner, { init: true, write: true });
      }, child => visit(child, inner));
      if (parameter.initializer) visit(parameter.initializer, inner);
    }
    if (!node.body) return;
    if (ts.isBlock(node.body)) for (const statement of node.body.statements) visit(statement, inner);
    else visit(node.body, inner);
  };

  /**
   * @param {ts.ClassLikeDeclaration} node
   * @param {Scope} outer
   */
  const visitClass = (node, outer) => {
    if (ts.isClassDeclaration(node) && node.name) define(outer, node.name, 'class', node);
    const scope = nest('class', node, outer);
    if (node.name) define(scope, node.name, 'class', node);
    for (const clause of node.heritageClauses ?? []) for (const type of clause.types) visit(type.expression, scope);
    for (const member of node.members) {
      // A method's computed key is visited by visitFunction, in this same scope.
      if (member.name && ts.isComputedPropertyName(member.name) && !isFunctionLike(member)) visit(member.name.expression, scope);
      if (ts.isPropertyDeclaration(member) && member.initializer) {
        visit(member.initializer, nest('class-field', member, scope));
      } else if (ts.isClassStaticBlockDeclaration(member)) {
        const block = nest('static-block', member, scope);
        for (const statement of member.body.statements) visit(statement, block);
      } else if (isFunctionLike(member)) {
        visitFunction(/** @type {ts.FunctionLikeDeclaration} */ (member), scope);
      }
    }
  };

  /**
   * @param {ts.Node} node
   * @param {Scope} scope
   */
  const visit = (node, scope) => {
    if (ts.isIdentifier(node)) {
      reference(node, scope, { read: true });
      return;
    }
    if (ts.isFunctionDeclaration(node)) {
      if (node.name) define(scope, node.name, 'function', node);
      visitFunction(node, scope);
      return;
    }
    if (isFunctionLike(node)) {
      visitFunction(/** @type {ts.FunctionLikeDeclaration} */ (node), scope);
      return;
    }
    if (ts.isClassDeclaration(node) || ts.isClassExpression(node)) {
      visitClass(node, scope);
      return;
    }
    if (ts.isVariableStatement(node)) {
      visitDeclarationList(node.declarationList, scope, false);
      return;
    }
    if (ts.isBlock(node)) {
      const block = nest('block', node, scope);
      for (const statement of node.statements) visit(statement, block);
      return;
    }
    if (ts.isForStatement(node)) {
      const lexical = node.initializer !== undefined && ts.isVariableDeclarationList(node.initializer) && (node.initializer.flags & ts.NodeFlags.BlockScoped) !== 0;
      const inner = lexical ? nest('for', node, scope) : scope;
      if (node.initializer) {
        if (ts.isVariableDeclarationList(node.initializer)) visitDeclarationList(node.initializer, inner, false);
        else visit(node.initializer, inner);
      }
      if (node.condition) visit(node.condition, inner);
      if (node.incrementor) visit(node.incrementor, inner);
      visit(node.statement, inner);
      return;
    }
    if (ts.isForInStatement(node) || ts.isForOfStatement(node)) {
      const list = ts.isVariableDeclarationList(node.initializer) ? node.initializer : undefined;

      const inner = list && (list.flags & ts.NodeFlags.BlockScoped) ? nest('for', node, scope) : scope;
      if (list) visitDeclarationList(list, inner, true);
      else visitTarget(node.initializer, inner, { write: true });
      visit(node.expression, inner);
      visit(node.statement, inner);
      return;
    }
    if (ts.isSwitchStatement(node)) {
      visit(node.expression, scope);
      const inner = nest('switch', node, scope);
      for (const clause of node.caseBlock.clauses) {
        if (ts.isCaseClause(clause)) visit(clause.expression, inner);
        for (const statement of clause.statements) visit(statement, inner);
      }
      return;
    }
    if (ts.isCatchClause(node)) {
      const inner = nest('catch', node, scope);
      if (node.variableDeclaration) {
        forEachBound(node.variableDeclaration.name, identifier => define(inner, identifier, 'catch', node), child => visit(child, inner));
      }
      visit(node.block, inner);
      return;
    }
    if (ts.isWithStatement(node)) {
      visit(node.expression, scope);
      visit(node.statement, nest('with', node, scope));
      return;
    }
    if (ts.isImportDeclaration(node)) {
      const clause = node.importClause;
      if (clause?.name) define(scope, clause.name, 'import', node);
      const bindings = clause?.namedBindings;
      if (bindings && ts.isNamespaceImport(bindings)) define(scope, bindings.name, 'import', node);
      if (bindings && ts.isNamedImports(bindings)) for (const element of bindings.elements) define(scope, element.name, 'import', node);
      return;
    }
    if (ts.isExportDeclaration(node)) {
      if (!node.moduleSpecifier && node.exportClause && ts.isNamedExports(node.exportClause)) {
        for (const element of node.exportClause.elements) {
          const local = element.propertyName ?? element.name;
          if (ts.isIdentifier(local)) reference(local, scope, { read: true });
        }
      }
      return;
    }
    if (isAssignment(node)) {
      visitTarget(node.left, scope, node.operatorToken.kind === ts.SyntaxKind.EqualsToken ? { write: true } : { read: true, write: true });
      visit(node.right, scope);
      return;
    }
    if ((ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
      (node.operator === ts.SyntaxKind.PlusPlusToken || node.operator === ts.SyntaxKind.MinusMinusToken)) {
      visitTarget(node.operand, scope, { read: true, write: true });
      return;
    }
    if (ts.isPropertyAccessExpression(node)) {
      visit(node.expression, scope);
      return;
    }
    if (ts.isPropertyAssignment(node)) {
      if (ts.isComputedPropertyName(node.name)) visit(node.name.expression, scope);
      visit(node.initializer, scope);
      return;
    }
    if (ts.isShorthandPropertyAssignment(node)) {
      reference(node.name, scope, { read: true });
      return;
    }
    if (ts.isLabeledStatement(node)) {
      visit(node.statement, scope);
      return;
    }
    // JSX, which ESLint parses in no measured kind under neostandard (a .js file with JSX is a
    // parse error there, so no corpus has one): a component's tag and an attribute's value read
    // the variables they name, as eslint-scope's JSX references do; an attribute's name and a
    // lower-case (intrinsic) tag do not.
    if (ts.isJsxAttribute(node)) {
      if (node.initializer) visit(node.initializer, scope);
      return;
    }
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName;
      if (ts.isIdentifier(tag) && /^[A-Z]/.test(tag.text)) reference(tag, scope, { read: true });
      else if (ts.isPropertyAccessExpression(tag)) visit(tag.expression, scope);
      visit(node.attributes, scope);
      return;
    }
    if (ts.isJsxClosingElement(node)) return;
    if (ts.isBreakOrContinueStatement(node) || ts.isMetaProperty(node) || ts.isTypeNode(node)) return;
    ts.forEachChild(node, child => visit(child, scope));
  };

  const module = nest('module', source, undefined);
  for (const statement of source.statements) visit(statement, module);

  for (const ref of references) {
    /** @type {Scope|undefined} */
    let scope = ref.from;
    while (scope && !resolvesIn(scope, ref)) {
      scope.through.push(ref);
      scope = scope.parent;
    }
    if (!scope) {
      continue;
    }

    ref.resolved = scope.variables.get(ref.identifier.text);
    ref.resolved?.references.push(ref);
  }
  return { module, scopes, variables };
}

/**
 * Parses as ESLint reads a file under neostandard: without a leading BOM, so that the columns of
 * line 1 are ESLint's, and with a top-level `await` read as the operator, as ESLint does in every
 * kind (`var await` is a parse error there, even in .cjs). TypeScript reparses top-level `await`
 * only in a file it takes for a module, one with an import or export: elsewhere `await⏎(f)()`
 * would be a call of a name.
 *
 * @param {string} fileName
 * @param {string} text
 * @returns {ts.SourceFile}
 */
export const parse = (fileName, text) => ts.createSourceFile(fileName, text.startsWith('\u{FEFF}') ? text.slice(1) : text, {
  languageVersion: ts.ScriptTarget.Latest,
  setExternalModuleIndicator: (/** @type {ts.SourceFile} */ file) => { Reflect.set(file, 'externalModuleIndicator', true); },
}, true, ts.ScriptKind.JS);
