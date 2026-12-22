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
 * The part of eslint-utils' getStaticValue this experiment follows: a string literal, a template
 * literal whose substitutions are all such strings, a regex literal, and an identifier whose only
 * declaration is a `const` with one of those as its initializer. Anything else is not followed
 * (undefined).
 *
 * @param {ts.Node|undefined} node
 * @param {Map<ts.Node, import('../../neostandard/scope/model.js').Variable>} resolved reference -> variable
 * @param {Set<ts.Node>} [seen]
 * @returns {{ value: string }|{ regex: ts.Node }|undefined}
 */
export function staticValue (node, resolved, seen = new Set()) {
  if (!node) return;
  const bare = ts.isParenthesizedExpression(node) ? staticValue(node.expression, resolved, seen) : undefined;
  if (bare) return bare;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return { value: node.text };
  if (node.kind === ts.SyntaxKind.RegularExpressionLiteral) return { regex: node };
  if (ts.isTemplateExpression(node)) {
    let value = node.head.text;
    for (const span of node.templateSpans) {
      const part = staticValue(span.expression, resolved, seen);
      if (!part || !('value' in part)) return;
      value += part.value + span.literal.text;
    }
    return { value };
  }
  if (!ts.isIdentifier(node) || seen.has(node)) return;
  seen.add(node);
  const variable = resolved.get(node);
  const [def, ...more] = variable?.defs ?? [];
  if (!def || more.length || def.kind !== 'const' || !ts.isVariableDeclaration(def.node) || !ts.isIdentifier(def.node.name)) return;
  const value = staticValue(def.node.initializer, resolved, seen);
  // getStaticValue gives a RegExp object for a regex literal, which this rule does not take.
  return value && 'value' in value ? value : undefined;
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
  return { calls: trackGlobalCalls(variables, globals, ['RegExp']).map(({ call }) => call), globals, resolved, source };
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
    const { calls, resolved, source } = read;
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
      const evaluated = staticValue(patternNode, resolved);
      if (!patternNode || !evaluated) continue;
      /** @type {string} */
      let pattern;
      /** @type {string|undefined} */
      let flags;
      if (flagsNode) {
        if ('regex' in evaluated) {
          const text = evaluated.regex.getText(source);
          pattern = text.slice(1, text.lastIndexOf('/'));
          checked.add(evaluated.regex);
        } else {
          pattern = evaluated.value;
        }
        const flagsValue = staticValue(flagsNode, resolved);
        flags = flagsValue && 'value' in flagsValue ? flagsValue.value : undefined;
      } else {
        if ('regex' in evaluated) continue;
        pattern = evaluated.value;
        flags = '';
      }
      if (flags === undefined) continue;
      let node = patternNode;
      while (ts.isParenthesizedExpression(node)) node = node.expression;
      if ('regex' in evaluated && evaluated.regex === node) report(node, misleading(pattern, flags), node.getStart(source) + 1);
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
