// Experiment, not shipped: six of neostandard's residual rules that read syntax or text only, over
// TypeScript's parser and scanner, with no scope model: no-dupe-keys, no-dupe-class-members,
// no-loss-of-precision, no-unexpected-multiline, no-irregular-whitespace and unicode-bom ('never').
// Ported from ESLint 10.16.0's lib/rules and utils/ast-utils.js (MIT, Copyright OpenJS Foundation
// and other contributors), with neostandard's options. The text is read as ESLint's SourceCode
// reads it: the scope model's parse strips a leading BOM, so positions match.

import { readFileSync } from 'node:fs';

import ts from 'typescript';

import { hasMisreadMember } from '../../neostandard/misread.js';
import { parse } from '../../neostandard/scope/model.js';

/** @typedef {{ file: string, line: number, column: number, message: string, rule: string }} Finding */

export const RULES = new Set(['no-dupe-class-members', 'no-dupe-keys', 'no-irregular-whitespace', 'no-loss-of-precision', 'no-unexpected-multiline', 'unicode-bom']);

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
 * @param {string} file
 * @param {string} raw the file's text, BOM included
 * @returns {Finding[]|undefined} undefined for a file TypeScript's parser misreads (UPSTREAM.md U22)
 */
export function checkText (file, raw) {
  const hasBom = raw.startsWith('\u{FEFF}');
  // parse strips the BOM, as ESLint's SourceCode does: the text the rules read is the parsed one.
  const source = parse(file, raw);
  const { text } = source;
  if (hasMisreadMember(source)) return;
  /** @type {Finding[]} */
  const findings = [];
  const at = (/** @type {number} */ position) => {
    const { character, line } = source.getLineAndCharacterOfPosition(position);
    return { column: character + 1, line: line + 1 };
  };
  const report = (/** @type {string} */ rule, /** @type {number} */ position, /** @type {string} */ message) => {
    findings.push({ ...at(position), file, message, rule });
  };
  if (hasBom) findings.push({ column: 1, file, line: 1, message: 'Unexpected Unicode BOM (Byte Order Mark).', rule: 'unicode-bom' });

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
    if (at(start).line !== at(previous).line) report('no-unexpected-multiline', start, MULTILINE[kind]);
  };

  /** @type {Array<{ start: { line: number, column: number }, end: { line: number, column: number } }>} */
  const strings = [];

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
        const at = member.name ? keyStart(member.name) : member.getChildren(source).find(child => child.kind === ts.SyntaxKind.ConstructorKeyword || ts.isStringLiteral(child));
        if (at) report('no-dupe-class-members', at.getStart(source), `Duplicate name '${name}'.`);
      }
    } else if (ts.isNumericLiteral(node)) {
      if (losesPrecision(node.getText(source))) report('no-loss-of-precision', node.getStart(source), 'This number literal will lose precision at runtime.');
    } else if (ts.isStringLiteral(node)) {
      if (ALL_IRREGULARS.test(node.getText(source))) {
        const start = at(node.getStart(source));
        const end = at(node.end);
        strings.push({ end: { column: end.column - 1, line: end.line }, start: { column: start.column - 1, line: start.line } });
      }
    } else if (ts.isElementAccessExpression(node) && !node.questionDotToken) {
      breakAfter(node.expression, 'property');
    } else if (ts.isCallExpression(node) && !node.questionDotToken && node.arguments.length > 0 && node.expression.kind !== ts.SyntaxKind.ImportKeyword) {
      breakAfter(node.expression, 'function');
    } else if (ts.isTaggedTemplateExpression(node)) {
      const start = node.template.getStart(source);
      if (at(node.tag.end).line !== at(start).line) report('no-unexpected-multiline', start, MULTILINE.taggedTemplate);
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

  if (ALL_IRREGULARS.test(text)) {
    const lines = text.split(LINE_BREAK);
    /** @type {Array<{ line: number, column: number }>} */
    let errors = [];
    for (const [index, line] of lines.entries()) {
      for (const match of line.matchAll(IRREGULAR_WHITESPACE)) errors.push({ column: match.index, line: index + 1 });
    }
    const breaks = /** @type {string[]} */ (text.match(LINE_BREAK) ?? []);
    let last = -1;
    for (const match of text.matchAll(IRREGULAR_LINE_TERMINATORS)) {
      const index = breaks.indexOf(match[0], last + 1) || 0;
      errors.push({ column: /** @type {string} */ (lines[index]).length, line: index + 1 });
      last = index;
    }
    for (const { end, start } of strings) {
      errors = errors.filter(error => error.line < start.line ||
        (error.line === start.line && error.column < start.column) ||
        (error.line === end.line && error.column >= end.column) ||
        error.line > end.line);
    }
    for (const error of errors) findings.push({ column: error.column + 1, file, line: error.line, message: 'Irregular whitespace not allowed.', rule: 'no-irregular-whitespace' });
  }
  return findings;
}

/**
 * @param {string[]} files
 * @param {string[]} [unchecked]
 * @returns {Finding[]}
 */
export function checkSyntax (files, unchecked = []) {
  /** @type {Finding[]} */
  const findings = [];
  for (const file of files) {
    // eslint-disable-next-line n/no-sync -- an experiment over one file at a time, as the owners
    const found = checkText(file, readFileSync(file, 'utf8'));
    if (found) for (const finding of found) findings.push(finding);
    else unchecked.push(file);
  }
  return findings;
}
