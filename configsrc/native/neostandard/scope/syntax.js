// The scope owner's syntax and text rules (ADR 0026 candidates; STATUS decision 13):
// no-dupe-keys, no-dupe-class-members, no-loss-of-precision, no-unexpected-multiline,
// no-irregular-whitespace and unicode-bom ('never'). They read the tree and TypeScript's scanner,
// not the scope model. Ported from ESLint 10.16.0's lib/rules and utils/ast-utils.js (MIT; see
// NOTICE.md), with neostandard's options, and measured first in experiments/syntax.

import ts from 'typescript';

/** The rules of this pass. */
export const SYNTAX_RULES = ['no-dupe-class-members', 'no-dupe-keys', 'no-irregular-whitespace', 'no-loss-of-precision', 'no-unexpected-multiline', 'unicode-bom'];

const unparenthesized = (/** @type {ts.Expression} */ node) => {
  let bare = node;
  while (ts.isParenthesizedExpression(bare)) bare = bare.expression;
  return bare;
};

/**
 * A numeric literal's value, from its text as ESTree's `value` has it.
 *
 * @param {string} raw
 */
const numberValue = (raw) => {
  const text = raw.replaceAll('_', '');
  return /^0[0-7]+$/u.test(text) ? Number.parseInt(text, 8) : Number(text);
};

/**
 * ESLint's getStaticPropertyName over a TypeScript property name: null where ESLint's is null.
 *
 * @param {ts.PropertyName} name
 * @returns {string|null}
 */
export function staticPropertyName (name) {
  if (ts.isIdentifier(name)) return name.text;
  const key = ts.isComputedPropertyName(name) ? unparenthesized(name.expression) : name;
  if (ts.isStringLiteral(key) || ts.isNoSubstitutionTemplateLiteral(key)) return key.text;
  if (ts.isNumericLiteral(key)) return String(numberValue(key.getText()));
  if (ts.isBigIntLiteral(key)) return String(BigInt(key.getText().replaceAll('_', '').slice(0, -1)));
  if (key.kind === ts.SyntaxKind.NullKeyword) return 'null';
  if (key.kind === ts.SyntaxKind.TrueKeyword) return 'true';
  if (key.kind === ts.SyntaxKind.FalseKeyword) return 'false';
  if (key.kind === ts.SyntaxKind.RegularExpressionLiteral) {
    const text = key.getText();
    const slash = text.lastIndexOf('/');
    try {
      return String(new RegExp(text.slice(1, slash), text.slice(slash + 1)));
    } catch {
      return null;
    }
  }
  return null;
}

/** @param {ts.PropertyName} name where ESTree's key starts */
const keyStart = name => (ts.isComputedPropertyName(name) ? unparenthesized(name.expression) : name);

/** @param {ts.Node} node */
const isStatic = node => ts.canHaveModifiers(node) && (ts.getModifiers(node) ?? []).some(modifier => modifier.kind === ts.SyntaxKind.StaticKeyword);

// no-loss-of-precision, ESLint's helpers as they are.
/** @param {string} value */
const removeLeadingZeros = (value) => {
  for (let index = 0; index < value.length; index++) if (value[index] !== '0') return value.slice(index);
  return value;
};
/** @param {string} value */
const removeTrailingZeros = (value) => {
  for (let index = value.length - 1; index >= 0; index--) if (value[index] !== '0') return value.slice(0, index + 1);
  return value;
};
/** @param {string} value */
const normalizeFloat = (value) => {
  const trimmed = removeLeadingZeros(value);
  const point = trimmed.indexOf('.');
  if (point === 0) {
    const digits = removeLeadingZeros(trimmed.slice(1));
    return { coefficient: digits, magnitude: digits.length - trimmed.length };
  }
  return point === -1
    ? { coefficient: trimmed, magnitude: trimmed.length - 1 }
    : { coefficient: trimmed.replace('.', ''), magnitude: point - 1 };
};
/** @param {string} value @param {boolean} asFloat */
const scientific = (value, asFloat) => {
  const [coefficient = '', exponent] = value.split('e', 2);
  const trimmed = removeLeadingZeros(coefficient);
  /** @type {{ coefficient: string, magnitude: number }} */
  const normalized = asFloat || value.includes('.')
    ? normalizeFloat(coefficient)
    : { coefficient: removeTrailingZeros(trimmed), magnitude: trimmed.length - 1 };
  // A decimal exponent, signed or not: what parseInt(exponent, 10) reads.
  if (exponent !== undefined) normalized.magnitude += Number(exponent);
  return normalized;
};

/**
 * @param {string} raw a numeric literal's text
 */
export function losesPrecision (raw) {
  const value = numberValue(raw);
  const baseTen = ['0x', '0X', '0b', '0B', '0o', '0O'].every(prefix => !raw.startsWith(prefix)) && !/^0[0-7]+$/u.test(raw);
  const text = raw.replaceAll('_', '');
  if (!baseTen) {
    const upper = text.toUpperCase();
    let base = 8;
    if (upper.startsWith('0B')) base = 2;
    else if (upper.startsWith('0X')) base = 16;
    return !upper.endsWith(value.toString(base).toUpperCase());
  }
  const requested = scientific(text.toLowerCase().replace(/\.(?=e|$)/u, ''), false);
  if (value === 0) return !/^0+$/u.test(requested.coefficient);
  if (requested.coefficient.length > 100) return true;
  const stored = scientific(value.toPrecision(requested.coefficient.length), true);
  return requested.magnitude !== stored.magnitude || requested.coefficient !== stored.coefficient;
}

const ALL_IRREGULARS = /[\f\v\u{0085}\u{FEFF}\u{00A0}\u{1680}\u{180E}\u{2000}-\u{200B}\u{202F}\u{205F}\u{3000}\u{2028}\u{2029}]/u;
const IRREGULAR_WHITESPACE = /[\f\v\u{0085}\u{FEFF}\u{00A0}\u{1680}\u{180E}\u{2000}-\u{200B}\u{202F}\u{205F}\u{3000}]+/gu;
const IRREGULAR_LINE_TERMINATORS = /[\u{2028}\u{2029}]/gu;
const LINE_BREAK = /\r\n|[\n\r\u{2028}\u{2029}]/gu;

const MULTILINE = {
  division: 'Unexpected newline between numerator and division operator.',
  'function': 'Unexpected newline between function and ( of function call.',
  property: 'Unexpected newline between object and [ of property access.',
  taggedTemplate: 'Unexpected newline between template tag and template literal.',
};

/**
 * The findings of the rules asked for, at offsets into the parsed text. The text is read as
 * ESLint's SourceCode reads it: model.js's parse strips a leading BOM, which `hasBom` reports.
 *
 * @param {ts.SourceFile} source
 * @param {boolean} hasBom whether the file began with a BOM before parsing
 * @param {string[]} rules
 * @returns {Array<{ at: number, message: string, rule: string }>}
 */
export function syntaxFindings (source, hasBom, rules) {
  const asked = new Set(rules);
  const { text } = source;
  /** @type {Array<{ at: number, message: string, rule: string }>} */
  const findings = [];
  const line = (/** @type {number} */ position) => source.getLineAndCharacterOfPosition(position).line;
  const report = (/** @type {string} */ rule, /** @type {number} */ at, /** @type {string} */ message) => {
    if (asked.has(rule)) findings.push({ at, message, rule });
  };
  if (hasBom) report('unicode-bom', 0, 'Unexpected Unicode BOM (Byte Order Mark).');

  const scanner = ts.createScanner(ts.ScriptTarget.Latest, true, ts.LanguageVariant.JSX, text);
  /** The start of the first token after `end` that is not `)`, and the end of the token before it. */
  const afterClosingParens = (/** @type {number} */ end) => {
    scanner.resetTokenState(end);
    let previous = end;
    while (scanner.scan() === ts.SyntaxKind.CloseParenToken) previous = scanner.getTokenEnd();
    return { previous, start: scanner.getTokenStart() };
  };
  const breakAfter = (/** @type {ts.Node} */ node, /** @type {keyof typeof MULTILINE} */ kind) => {
    const { previous, start } = afterClosingParens(node.end);
    if (line(start) !== line(previous)) report('no-unexpected-multiline', start, MULTILINE[kind]);
  };

  /** Strings with irregular whitespace, as ESLint's locations: 1-based lines, 0-based columns. */
  /** @type {Array<{ start: { line: number, column: number }, end: { line: number, column: number } }>} */
  const strings = [];
  const loc = (/** @type {number} */ position) => {
    const { character, line: index } = source.getLineAndCharacterOfPosition(position);
    return { column: character, line: index + 1 };
  };

  /** @param {ts.Node} node */
  const visit = (node) => {
    if (ts.isObjectLiteralExpression(node)) {
      /** @type {Map<string, { get: boolean, set: boolean }>} */
      const properties = new Map();
      for (const property of node.properties) {
        if (ts.isSpreadAssignment(property)) continue;
        const name = staticPropertyName(property.name);
        if (name === null) continue;
        let kind = 'init';
        if (ts.isGetAccessorDeclaration(property)) kind = 'get';
        else if (ts.isSetAccessorDeclaration(property)) kind = 'set';
        if (name === '__proto__' && ts.isPropertyAssignment(property) && !ts.isComputedPropertyName(property.name)) continue;
        const entry = properties.get(name) ?? { get: false, set: false };
        properties.set(name, entry);
        const getting = kind === 'init' || kind === 'get';
        const setting = kind === 'init' || kind === 'set';
        if ((getting && entry.get) || (setting && entry.set)) {
          report('no-dupe-keys', keyStart(property.name).getStart(source), `Duplicate key '${name}'.`);
        }
        if (getting) entry.get = true;
        if (setting) entry.set = true;
      }
    } else if (ts.isClassDeclaration(node) || ts.isClassExpression(node)) {
      /** @type {Map<string, { init: boolean, get: boolean, set: boolean }>} */
      const states = new Map();
      for (const member of node.members) {
        let kind;
        // `static constructor () {}` is a constructor to TypeScript and a static method to ESTree.
        if (ts.isMethodDeclaration(member) || (ts.isConstructorDeclaration(member) && isStatic(member))) kind = 'method';
        else if (ts.isGetAccessorDeclaration(member)) kind = 'get';
        else if (ts.isSetAccessorDeclaration(member)) kind = 'set';
        else if (ts.isPropertyDeclaration(member) && (ts.getModifiers(member) ?? []).every(modifier => modifier.kind !== ts.SyntaxKind.AccessorKeyword)) kind = 'field';
        if (!kind) continue;
        const name = ts.isConstructorDeclaration(member) ? 'constructor' : (member.name && staticPropertyName(member.name));
        if (name === undefined) continue;
        if (name === null) continue;
        const key = `${isStatic(member) ? 'static' : 'instance'} ${name}`;
        const state = states.get(key) ?? { get: false, init: false, set: false };
        states.set(key, state);
        let duplicate;
        if (kind === 'get') {
          duplicate = state.init || state.get;
          state.get = true;
        } else if (kind === 'set') {
          duplicate = state.init || state.set;
          state.set = true;
        } else {
          duplicate = state.init || state.get || state.set;
          state.init = true;
        }
        if (!duplicate) continue;
        const keyNode = member.name ? keyStart(member.name) : member.getChildren(source).find(child => child.kind === ts.SyntaxKind.ConstructorKeyword || ts.isStringLiteral(child));
        if (keyNode) report('no-dupe-class-members', keyNode.getStart(source), `Duplicate name '${name}'.`);
      }
    } else if (ts.isNumericLiteral(node)) {
      if (losesPrecision(node.getText(source))) report('no-loss-of-precision', node.getStart(source), 'This number literal will lose precision at runtime.');
    } else if (ts.isStringLiteral(node)) {
      if (ALL_IRREGULARS.test(node.getText(source))) {
        strings.push({ end: loc(node.end), start: loc(node.getStart(source)) });
      }
    } else if (ts.isElementAccessExpression(node) && !node.questionDotToken) {
      breakAfter(node.expression, 'property');
    } else if (ts.isCallExpression(node) && !node.questionDotToken && node.arguments.length > 0 && node.expression.kind !== ts.SyntaxKind.ImportKeyword) {
      breakAfter(node.expression, 'function');
    } else if (ts.isTaggedTemplateExpression(node)) {
      const start = node.template.getStart(source);
      if (line(node.tag.end) !== line(start)) report('no-unexpected-multiline', start, MULTILINE.taggedTemplate);
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.SlashToken) {
      const inner = unparenthesized(node.left);
      if (ts.isBinaryExpression(inner) && inner.operatorToken.kind === ts.SyntaxKind.SlashToken) {
        scanner.resetTokenState(node.operatorToken.end);
        const after = scanner.scan();
        // ESLint's Identifier token; TypeScript's scanner gives a keyword's own kind (`/is`).
        if ((after === ts.SyntaxKind.Identifier || (after >= ts.SyntaxKind.FirstKeyword && after <= ts.SyntaxKind.LastKeyword)) && /^[dgimsuvy]+$/u.test(scanner.getTokenText()) && scanner.getTokenStart() === node.operatorToken.end) {
          breakAfter(inner.left, 'division');
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);

  if (asked.has('no-irregular-whitespace') && ALL_IRREGULARS.test(text)) {
    const lines = text.split(LINE_BREAK);
    /** @type {Array<{ line: number, column: number }>} */
    let errors = [];
    for (const [index, sourceLine] of lines.entries()) {
      for (const match of sourceLine.matchAll(IRREGULAR_WHITESPACE)) errors.push({ column: match.index, line: index + 1 });
    }
    const breaks = /** @type {string[]} */ (text.match(LINE_BREAK) ?? []);
    let last = -1;
    for (const match of text.matchAll(IRREGULAR_LINE_TERMINATORS)) {
      const index = breaks.indexOf(match[0], last + 1) || 0;
      errors.push({ column: /** @type {string} */ (lines[index]).length, line: index + 1 });
      last = index;
    }
    // ESLint's removeWhitespaceError, string by string, as it visits them.
    for (const { end, start } of strings) {
      errors = errors.filter(error => error.line < start.line ||
        (error.line === start.line && error.column < start.column) ||
        (error.line === end.line && error.column >= end.column) ||
        error.line > end.line);
    }
    const starts = source.getLineStarts();
    for (const error of errors) report('no-irregular-whitespace', /** @type {number} */ (starts[error.line - 1]) + error.column, 'Irregular whitespace not allowed.');
  }
  return findings;
}
