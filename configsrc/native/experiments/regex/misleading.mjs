// Experiment, not shipped: ESLint's no-misleading-character-class over TypeScript's parser, with
// ESLint's own copy of regexpp (resolved from ESLint's location, so its version is ESLint's). Ported
// from ESLint 10.16.0's lib/rules/no-misleading-character-class.js and utils/unicode (MIT, Copyright
// OpenJS Foundation and other contributors), with its utils/char-source.js for positions in string
// and template literals; regexpp is MIT, Copyright Toru Nagashima. Patterns passed to `RegExp(…)`
// are followed through the scope owner's port of eslint-utils' ReferenceTracker; of
// getStaticValue, only the forms named in staticValue() below (README.md).

import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

import ts from 'typescript';

import { hasMisreadMember } from '../../neostandard/misread.js';
import { configuredGlobals } from '../../neostandard/scope.js';
import { analyze, parse } from '../../neostandard/scope/model.js';
import { trackGlobalCalls } from '../../neostandard/scope/rules.js';

const fromEslint = createRequire(createRequire(import.meta.url).resolve('eslint'));
/** @type {typeof import('@eslint-community/regexpp')} */
export const regexpp = fromEslint('@eslint-community/regexpp');
// eslint-disable-next-line n/no-sync -- read once, at load
export const REGEXPP_VERSION = /** @type {string} */ (JSON.parse(readFileSync(fromEslint.resolve('@eslint-community/regexpp/package.json'), 'utf8')).version);

/** @typedef {import('@eslint-community/regexpp').AST.Character} Character */

const isCombiningCharacter = (/** @type {number} */ codePoint) => /^\p{M}$/u.test(String.fromCodePoint(codePoint));
const isEmojiModifier = (/** @type {number} */ code) => code >= 0x1F_3F_B && code <= 0x1F_3F_F;
const isRegionalIndicatorSymbol = (/** @type {number} */ code) => code >= 0x1F_1E_6 && code <= 0x1F_1F_F;
const isSurrogatePair = (/** @type {number} */ lead, /** @type {number} */ tail) => lead >= 0xD8_00 && lead < 0xDC_00 && tail >= 0xDC_00 && tail < 0xE0_00;
const isUnicodeCodePointEscape = (/** @type {Character} */ char) => /^\\u\{[\da-f]+\}$/iu.test(char.raw);

/**
 * ESLint's iterateCharacterSequence: a class's runs of characters, a range splitting its run.
 *
 * @param {import('@eslint-community/regexpp').AST.CharacterClassElement[]} nodes
 * @returns {Generator<Character[]>}
 */
function * sequences (nodes) {
  /** @type {Character[]} */
  let run = [];
  for (const node of nodes) {
    if (node.type === 'Character') run.push(node);
    else if (node.type === 'CharacterClassRange') {
      run.push(node.min);
      yield run;
      run = [node.max];
    } else if (run.length) {
      yield run;
      run = [];
    }
  }
  if (run.length) yield run;
}

/** @type {Record<string, (chars: Character[]) => Character[][]>} ESLint's findCharacterSequences, in its order */
const FINDERS = {
  surrogatePairWithoutUFlag: chars => chars.flatMap((char, index) => {
    const previous = chars[index - 1];
    return previous && isSurrogatePair(previous.value, char.value) && !isUnicodeCodePointEscape(previous) && !isUnicodeCodePointEscape(char) ? [[previous, char]] : [];
  }),
  surrogatePair: chars => chars.flatMap((char, index) => {
    const previous = chars[index - 1];
    return previous && isSurrogatePair(previous.value, char.value) && (isUnicodeCodePointEscape(previous) || isUnicodeCodePointEscape(char)) ? [[previous, char]] : [];
  }),
  combiningClass: chars => chars.flatMap((char, index) => {
    const previous = chars[index - 1];
    return previous && isCombiningCharacter(char.value) && !isCombiningCharacter(previous.value) ? [[previous, char]] : [];
  }),
  emojiModifier: chars => chars.flatMap((char, index) => {
    const previous = chars[index - 1];
    return previous && isEmojiModifier(char.value) && !isEmojiModifier(previous.value) ? [[previous, char]] : [];
  }),
  regionalIndicatorSymbol: chars => chars.flatMap((char, index) => {
    const previous = chars[index - 1];
    return previous && isRegionalIndicatorSymbol(char.value) && isRegionalIndicatorSymbol(previous.value) ? [[previous, char]] : [];
  }),
  zwj: (chars) => {
    /** @type {Character[][]} */
    const found = [];
    /** @type {Character[]|undefined} */
    let sequence;
    for (const [index, char] of chars.entries()) {
      const previous = chars[index - 1];
      const next = chars[index + 1];
      if (!previous || !next || char.value !== 0x20_0D || previous.value === 0x20_0D || next.value === 0x20_0D) continue;
      if (sequence && sequence.at(-1) === previous) sequence.push(char, next);
      else {
        if (sequence) found.push(sequence);
        sequence = chars.slice(index - 1, index + 2);
      }
    }
    if (sequence) found.push(sequence);
    return found;
  },
};

export const MESSAGES = {
  combiningClass: 'Unexpected combined character in character class.',
  emojiModifier: 'Unexpected modified Emoji in character class.',
  regionalIndicatorSymbol: 'Unexpected national flag in character class.',
  surrogatePair: 'Unexpected surrogate pair in character class.',
  surrogatePairWithoutUFlag: 'Unexpected surrogate pair in character class. Use \'u\' flag.',
  zwj: 'Unexpected joined character sequence in character class.',
};

const parser = new regexpp.RegExpParser();

/**
 * ESLint's verify, for a pattern: its matches, each as [kind, offset in the pattern].
 *
 * @param {string} pattern
 * @param {string} flags
 * @returns {Array<[keyof typeof MESSAGES, number]>}
 */
export function misleading (pattern, flags) {
  let ast;
  try {
    ast = parser.parsePattern(pattern, 0, pattern.length, { unicode: flags.includes('u'), unicodeSets: flags.includes('v') });
  } catch {
    return [];
  }
  /** @type {Map<string, Character[][]>} */
  const byKind = new Map();
  regexpp.visitRegExpAST(ast, {
    onCharacterClassEnter (node) {
      for (const chars of sequences(node.elements)) {
        for (const [kind, find] of Object.entries(FINDERS)) byKind.set(kind, [...(byKind.get(kind) ?? []), ...find(chars)]);
      }
    },
  });
  return [...byKind].flatMap(([kind, matches]) => matches.map(chars => /** @type {[keyof typeof MESSAGES, number]} */ ([kind, /** @type {Character} */ (chars[0]).start])));
}

const SIMPLE_ESCAPES = /** @type {Record<string, string>} */ ({ b: '\b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v' });

/**
 * ESLint's parseStringLiteral and parseTemplateToken (utils/char-source.js): where each code unit
 * of a string or template literal's value comes from in its source text.
 *
 * @param {string} source the literal's text, quotes or backticks included
 * @returns {Array<{ start: number, end: number }>}
 */
export function codeUnits (source) {
  const template = source[0] === '`';
  /** @type {Array<{ start: number, end: number }>} */
  const units = [];
  let pos = 1;
  for (;;) {
    const char = source[pos];
    if (char === undefined || char === (template ? '`' : source[0]) || (template && char === '$' && source[pos + 1] === '{')) break;
    if (char !== '\\') {
      const length = template && char === '\r' && source[pos + 1] === '\n' ? 2 : 1;
      units.push({ end: pos + length, start: pos });
      pos += length;
      continue;
    }
    const start = pos;
    const next = /** @type {string} */ (source[pos + 1]);
    pos += 2;
    /** @type {string} */
    let value;
    if (next in SIMPLE_ESCAPES) value = /** @type {string} */ (SIMPLE_ESCAPES[next]);
    else if (next === 'x') {
      value = String.fromCodePoint(Number.parseInt(source.slice(pos, pos + 2), 16));
      pos += 2;
    } else if (next === 'u') {
      const braced = /\{([\da-f]+)\}/iuy;
      braced.lastIndex = pos;
      const match = braced.exec(source);
      if (match) {
        value = String.fromCodePoint(Number.parseInt(/** @type {string} */ (match[1]), 16));
        pos = braced.lastIndex;
      } else {
        value = String.fromCodePoint(Number.parseInt(source.slice(pos, pos + 4), 16));
        pos += 4;
      }
    } else if (['\n', '\r', '\u{2028}', '\u{2029}'].includes(next)) {
      if (next === '\r' && source[pos] === '\n') pos++;
      value = '';
    } else if (/[0-7]/u.test(next)) {
      const octal = /** @type {string} */ (/^[0-7]+/u.exec(source.slice(pos - 1, pos - 1 + (next <= '3' ? 3 : 2)))?.[0]);
      pos += octal.length - 1;
      value = String.fromCodePoint(Number.parseInt(octal, 8));
    } else {
      value = next;
    }
    for (let unit = 0; unit < value.length; unit++) units.push({ end: pos, start });
  }
  return units;
}

/**
 * eslint-utils' hasMutationInProperty, for a variable whose value is an object: a reference that,
 * through member accesses, is assigned, updated, or has a mutating array method called on it.
 *
 * @param {import('../../neostandard/scope/model.js').Variable} variable
 */
const hasMutationInProperty = (variable) => variable.references.some(({ identifier }) => {
  /** @type {ts.Node} */
  let node = identifier;
  while (ts.isPropertyAccessExpression(node.parent) || ts.isElementAccessExpression(node.parent)) node = node.parent;
  const { parent } = node;
  if (ts.isBinaryExpression(parent) && parent.left === node && parent.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && parent.operatorToken.kind <= ts.SyntaxKind.LastAssignment) return true;
  if ((ts.isPrefixUnaryExpression(parent) || ts.isPostfixUnaryExpression(parent)) && [ts.SyntaxKind.PlusPlusToken, ts.SyntaxKind.MinusMinusToken].includes(parent.operator)) return true;
  if (!ts.isCallExpression(parent) || parent.expression !== node || node === identifier) return false;
  let name;
  if (ts.isPropertyAccessExpression(node)) name = node.name.text;
  else if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)) name = node.argumentExpression.text;
  return ['copyWithin', 'fill', 'pop', 'push', 'reverse', 'shift', 'sort', 'splice', 'unshift'].includes(name ?? '');
});

/* eslint-disable eqeqeq -- getStaticValue's own operators */
/**
 * getStaticValue's binary operators (not `in`, `instanceof`, or the logical ones). The operands are
 * the evaluator's own strings, numbers, booleans, arrays and regexes.
 *
 * @type {Map<ts.SyntaxKind, (left: any, right: any) => any>}
 */
const BINARY = new Map([
  [ts.SyntaxKind.EqualsEqualsToken, (left, right) => left == right],
  [ts.SyntaxKind.ExclamationEqualsToken, (left, right) => left != right],
  [ts.SyntaxKind.EqualsEqualsEqualsToken, (left, right) => left === right],
  [ts.SyntaxKind.ExclamationEqualsEqualsToken, (left, right) => left !== right],
  [ts.SyntaxKind.LessThanToken, (left, right) => left < right],
  [ts.SyntaxKind.LessThanEqualsToken, (left, right) => left <= right],
  [ts.SyntaxKind.GreaterThanToken, (left, right) => left > right],
  [ts.SyntaxKind.GreaterThanEqualsToken, (left, right) => left >= right],
  [ts.SyntaxKind.LessThanLessThanToken, (left, right) => left << right],
  [ts.SyntaxKind.GreaterThanGreaterThanToken, (left, right) => left >> right],
  [ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken, (left, right) => left >>> right],
  [ts.SyntaxKind.PlusToken, (left, right) => left + right],
  [ts.SyntaxKind.MinusToken, (left, right) => left - right],
  [ts.SyntaxKind.AsteriskToken, (left, right) => left * right],
  [ts.SyntaxKind.SlashToken, (left, right) => left / right],
  [ts.SyntaxKind.PercentToken, (left, right) => left % right],
  [ts.SyntaxKind.AsteriskAsteriskToken, (left, right) => left ** right],
  [ts.SyntaxKind.BarToken, (left, right) => left | right],
  [ts.SyntaxKind.CaretToken, (left, right) => left ^ right],
  [ts.SyntaxKind.AmpersandToken, (left, right) => left & right],
]);
/* eslint-enable eqeqeq */

const REGEXP_GETTERS = new Set(['dotAll', 'flags', 'global', 'hasIndices', 'ignoreCase', 'multiline', 'source', 'sticky', 'unicode']);

/**
 * A regex literal's value, as the parser would build it: compiled, never run.
 *
 * @param {ts.Node} node
 * @returns {RegExp|undefined}
 */
const regexValue = (node) => {
  const text = node.getText();
  const slash = text.lastIndexOf('/');
  try {
    return new RegExp(text.slice(1, slash), text.slice(slash + 1));
  } catch {
    // An invalid literal has no value; ESLint would not parse the file.
  }
};

/**
 * The part of eslint-utils' getStaticValue this experiment follows, with the same semantics:
 * string, number and regex literals; template literals and `String.raw` templates whose
 * substitutions are static; its binary operators; a regex's `source`, `flags` and other getters getStaticValue
 * allows; array literals and their `join`; and an identifier whose only declaration has a static
 * initializer and is a `const`, or a `let` or `var` written once and only read after
 * (isEffectivelyConst), an array or regex only while its properties are not mutated. Anything else
 * is not followed (undefined): unary and logical operators, conditionals, spreads, other calls,
 * object literals, other member accesses, and the values of built-in globals.
 *
 * @param {ts.Node|undefined} node
 * @param {{ resolved: Map<ts.Node, import('../../neostandard/scope/model.js').Variable>, globals: Map<string, import('../../neostandard/scope/model.js').Variable> }} scope
 * @param {Set<ts.Node>} [seen]
 * @returns {{ value: unknown }|undefined}
 */
export function staticValue (node, scope, seen = new Set()) {
  return staticValueOf(unparenthesized(node), scope, seen);
}

/**
 * ESTree has no parenthesis nodes.
 *
 * @template {ts.Node|undefined} T
 * @param {T} node
 * @returns {T|ts.Expression}
 */
const unparenthesized = (node) => {
  /** @type {T|ts.Expression} */
  let bare = node;
  while (bare && ts.isParenthesizedExpression(bare)) bare = bare.expression;
  return bare;
};

/**
 * @param {ts.Node|undefined} node not parenthesized
 * @param {Parameters<typeof staticValue>[1]} scope
 * @param {Set<ts.Node>} seen
 * @returns {ReturnType<typeof staticValue>}
 */
function staticValueOf (node, scope, seen) {
  if (!node) return;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return { value: node.text };
  if (ts.isNumericLiteral(node)) return { value: Number(node.text) };
  if (node.kind === ts.SyntaxKind.RegularExpressionLiteral) {
    const value = regexValue(node);
    return value && { value };
  }
  if (ts.isTemplateExpression(node)) {
    let value = node.head.text;
    for (const span of node.templateSpans) {
      const part = staticValue(span.expression, scope, seen);
      if (!part) return;
      value += String(part.value) + span.literal.text;
    }
    return { value };
  }
  if (ts.isTaggedTemplateExpression(node)) {
    const { template } = node;
    const tag = unparenthesized(node.tag);
    const object = ts.isPropertyAccessExpression(tag) ? unparenthesized(tag.expression) : undefined;
    const isStringRaw = ts.isPropertyAccessExpression(tag) && object && ts.isIdentifier(object) && object.text === 'String' &&
      tag.name.text === 'raw' && !scope.resolved.has(object) && scope.globals.has('String');
    if (!isStringRaw) return;
    if (ts.isNoSubstitutionTemplateLiteral(template)) return { value: String.raw({ raw: [template.rawText ?? ''] }) };
    /** @type {unknown[]} */
    const substitutions = [];
    for (const span of template.templateSpans) {
      const part = staticValue(span.expression, scope, seen);
      if (!part) return;
      substitutions.push(part.value);
    }
    const raw = [template.head.rawText ?? '', ...template.templateSpans.map(span => span.literal.rawText ?? '')];
    return { value: String.raw({ raw }, ...substitutions) };
  }
  if (ts.isBinaryExpression(node)) {
    const operate = BINARY.get(node.operatorToken.kind);
    if (!operate) return;
    const left = staticValue(node.left, scope, seen);
    const right = staticValue(node.right, scope, seen);
    return left && right ? { value: operate(left.value, right.value) } : undefined;
  }
  if (ts.isArrayLiteralExpression(node)) {
    /** @type {unknown[]} */
    const value = [];
    for (const element of node.elements) {
      const item = ts.isSpreadElement(element) || ts.isOmittedExpression(element) ? undefined : staticValue(element, scope, seen);
      if (!item) return;
      value.push(item.value);
    }
    return { value: /** @type {any} */ (value) };
  }
  const callee = ts.isCallExpression(node) ? unparenthesized(node.expression) : undefined;
  if (ts.isCallExpression(node) && callee && ts.isPropertyAccessExpression(callee) && callee.name.text === 'join') {
    const array = staticValue(callee.expression, scope, seen);
    const args = node.arguments.map(argument => staticValue(argument, scope, seen));
    if (!Array.isArray(array?.value) || args.some(argument => !argument)) return;
    return { value: array.value.join(...args.map(argument => /** @type {any} */ (argument?.value))) };
  }
  if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.name)) {
    const object = staticValue(node.expression, scope, seen);
    if (object?.value instanceof RegExp && REGEXP_GETTERS.has(node.name.text)) {
      return { value: /** @type {Record<string, string|boolean>} */ (/** @type {unknown} */ (object.value))[node.name.text] };
    }
    return;
  }
  if (!ts.isIdentifier(node) || seen.has(node)) return;
  seen.add(node);
  const variable = scope.resolved.get(node);
  const [def, ...more] = variable?.defs ?? [];
  if (!variable || !def || more.length || !ts.isVariableDeclaration(def.node) || !ts.isIdentifier(def.node.name)) return;
  if (def.kind !== 'const') {
    if (def.kind !== 'let' && def.kind !== 'var') return;
    const inits = variable.references.filter(reference => reference.init).length;
    const reads = variable.references.filter(reference => reference.read && !reference.write).length;
    if (inits !== 1 || reads + inits !== variable.references.length) return;
  }
  const value = staticValue(def.node.initializer, scope, seen);
  if (typeof value?.value === 'object' && hasMutationInProperty(variable)) return;
  return value;
}

/**
 * eslint-utils' getStringIfConstant over staticValue.
 *
 * @param {ts.Node|undefined} node
 * @param {Parameters<typeof staticValue>[1]} scope
 * @returns {string|undefined}
 */
export function stringIfConstant (node, scope) {
  const value = staticValue(node, scope);
  return value && String(value.value);
}

/**
 * A file as both rules read it: its tree, its references, and its calls of the global `RegExp`
 * (ReferenceTracker's iterateGlobalReferences), or undefined for a file TypeScript's parser
 * misreads (UPSTREAM.md U22).
 *
 * @param {string} file
 */
export function readRegexFile (file) {
  // eslint-disable-next-line n/no-sync -- an experiment over one file at a time, as the owners
  const source = parse(file, readFileSync(file, 'utf8'));
  if (hasMisreadMember(source)) return;
  const { module, variables } = analyze(source);
  /** @type {Map<ts.Node, import('../../neostandard/scope/model.js').Variable>} */
  const resolved = new Map();
  for (const variable of variables) for (const reference of variable.references) resolved.set(reference.identifier, variable);
  const globals = new Map(configuredGlobals(module).map(variable => [variable.name, variable]));
  return { calls: trackGlobalCalls(variables, globals, ['RegExp']).map(({ call }) => call), globals, resolved, scope: { globals, resolved }, source };
}

/**
 * @param {string[]} files
 * @param {string[]} [unchecked] collects the files TypeScript's parser misreads (UPSTREAM.md U22)
 * @returns {Array<{ file: string, line: number, column: number, message: string, rule: string }>}
 */
export function checkMisleading (files, unchecked = []) {
  /** @type {Array<{ file: string, line: number, column: number, message: string, rule: string }>} */
  const findings = [];
  for (const file of files) {
    const read = readRegexFile(file);
    if (!read) {
      unchecked.push(file);
      continue;
    }
    const { calls, scope, source } = read;
    /**
     * @param {ts.Node} node
     * @param {Array<[keyof typeof MESSAGES, number]>} found
     * @param {number} [start] where offsets count from: the pattern's start in a regex literal;
     *   without it, each kind with a finding is reported once, at the node
     * @param {Array<{ start: number, end: number }>} [units] a string literal's code units
     */
    const report = (node, found, start, units) => {
      const at = (/** @type {number} */ offset) => {
        if (start === undefined) return node.getStart(source);
        return units ? node.getStart(source) + /** @type {{ start: number }} */ (units[offset]).start : start + offset;
      };
      const kinds = start === undefined ? [...new Map(found.map(([kind, offset]) => [kind, offset]))] : found;
      for (const [kind, offset] of kinds) {
        const { character, line } = source.getLineAndCharacterOfPosition(at(offset));
        findings.push({
          column: character + 1, file, line: line + 1, message: MESSAGES[kind], rule: 'no-misleading-character-class',
        });
      }
    };
    /** @type {Set<ts.Node>} */
    const checked = new Set();
    for (const call of calls) {
      const [patternNode, flagsNode] = call.arguments ?? [];
      if (!patternNode) continue;
      let node = patternNode;
      while (ts.isParenthesizedExpression(node)) node = node.expression;
      // getStaticValueOrRegex: a regex literal as its pattern; any other RegExp object is not taken.
      const literal = node.kind === ts.SyntaxKind.RegularExpressionLiteral;
      const evaluated = literal ? undefined : staticValue(node, scope);
      if (!literal && (!evaluated || evaluated.value instanceof RegExp)) continue;
      // Without flags, a regex literal is checked where it stands, not through the call.
      if (literal && !flagsNode) continue;
      const text = node.getText(source);
      const pattern = literal ? text.slice(1, text.lastIndexOf('/')) : String(evaluated?.value);
      const flags = flagsNode ? stringIfConstant(flagsNode, scope) : '';
      if (literal) checked.add(node);
      if (flags === undefined) continue;
      if (literal) report(node, misleading(pattern, flags), node.getStart(source) + 1);
      else if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) report(node, misleading(pattern, flags), 0, codeUnits(node.getText(source)));
      else report(node, misleading(pattern, flags));
    }
    /** @param {ts.Node} node */
    const visit = (node) => {
      if (node.kind === ts.SyntaxKind.RegularExpressionLiteral && !checked.has(node)) {
        const text = node.getText(source);
        const slash = text.lastIndexOf('/');
        const start = node.getStart(source) + 1;
        for (const [kind, offset] of misleading(text.slice(1, slash), text.slice(slash + 1))) {
          const { character, line } = source.getLineAndCharacterOfPosition(start + offset);
          findings.push({
            column: character + 1, file, line: line + 1, message: MESSAGES[kind], rule: 'no-misleading-character-class',
          });
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return findings;
}
