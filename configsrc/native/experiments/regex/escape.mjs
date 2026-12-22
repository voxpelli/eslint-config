// Experiment, not shipped: ESLint's no-useless-escape over TypeScript's parser, with ESLint's own
// copy of regexpp. Ported from ESLint 10.16.0's lib/rules/no-useless-escape.js (MIT, Copyright
// OpenJS Foundation and other contributors), with neostandard's options (none: no
// allowRegexCharacters). Reports each useless escape at its backslash, in string literals,
// untagged template literals and regex literals, where the ast-grep candidate reports a line once
// (STATUS decision 8).

import ts from 'typescript';

import { readRegexFile, regexpp } from './misleading.mjs';

const VALID_STRING_ESCAPES = new Set([...'\\nrvtbfux', '\r\n', '\r', '\n', '\u{2028}', '\u{2029}']);
const REGEX_GENERAL_ESCAPES = new Set('\\bcdDfnpPrsStvwWxu0123456789]');
const REGEX_NON_CHARCLASS_ESCAPES = new Set([...REGEX_GENERAL_ESCAPES, ...'^/.$*+?[{}|()Bk']);
const REGEX_CLASSSET_CHARACTER_ESCAPES = new Set([...REGEX_GENERAL_ESCAPES, ...'q/[{}|()-']);
const REGEX_CLASS_SET_RESERVED_DOUBLE_PUNCTUATOR = new Set('!#$%&*+,.:;<=>?@^`~');

const parser = new regexpp.RegExpParser();

/**
 * ESLint's validateRegExp: the offset in the pattern of each useless escape's backslash, with the
 * escaped character.
 *
 * @param {string} pattern
 * @param {string} flags
 * @returns {Array<[number, string]>}
 */
export function uselessRegexEscapes (pattern, flags) {
  const unicodeSets = flags.includes('v');
  let ast;
  try {
    ast = parser.parsePattern(pattern, 0, pattern.length, { unicode: flags.includes('u'), unicodeSets });
  } catch {
    return [];
  }
  /** @type {Array<import('@eslint-community/regexpp').AST.CharacterClass|import('@eslint-community/regexpp').AST.ExpressionCharacterClass>} */
  const classes = [];
  /** @type {Array<[number, string]>} */
  const found = [];
  regexpp.visitRegExpAST(ast, {
    onCharacterClassEnter (node) {
      classes.unshift(node);
    },
    onCharacterClassLeave: () => classes.shift(),
    onCharacterEnter (character) {
      if (!character.raw.startsWith('\\')) return;
      const escaped = character.raw.slice(1);
      if (escaped !== String.fromCodePoint(character.value)) return;
      const [inClass] = classes;
      let allowed = REGEX_NON_CHARCLASS_ESCAPES;
      if (inClass) allowed = unicodeSets ? REGEX_CLASSSET_CHARACTER_ESCAPES : REGEX_GENERAL_ESCAPES;
      if (allowed.has(escaped)) return;
      if (inClass) {
        if (escaped === '^' && inClass.start + 1 === character.start) return;
        if (!unicodeSets) {
          if (escaped === '-' && inClass.start + 1 !== character.start && character.end !== inClass.end - 1) return;
        } else if (REGEX_CLASS_SET_RESERVED_DOUBLE_PUNCTUATOR.has(escaped)) {
          if (pattern[character.end] === escaped) return;
          const previous = pattern[character.start - 1] === escaped;
          if (previous && (escaped !== '^' || !inClass.negate || inClass.start + 1 < character.start - 1)) return;
        }
      }
      found.push([character.start, escaped]);
    },
    onExpressionCharacterClassEnter (node) {
      classes.unshift(node);
    },
    onExpressionCharacterClassLeave: () => classes.shift(),
  });
  return found;
}

/**
 * ESLint's validateString over a string literal's or template element's text (a template element
 * with its delimiters, as ESTree's range has them): the offset of each useless escape's backslash.
 *
 * @param {string} text
 * @param {boolean} template
 * @returns {Array<[number, string]>}
 */
export function uselessStringEscapes (text, template) {
  /** @type {Array<[number, string]>} */
  const found = [];
  for (const match of text.matchAll(/\\\D/gu)) {
    const escaped = /** @type {string} */ (match[0][1]);
    let useless = !VALID_STRING_ESCAPES.has(escaped);
    let quote = escaped === text[0];
    if (template) {
      quote = escaped === '`';
      if (escaped === '$') useless = text[match.index + 2] !== '{';
      else if (escaped === '{') useless = text[match.index - 1] !== '$';
    }
    if (useless && !quote) found.push([match.index, match[0].slice(1)]);
  }
  return found;
}

/** @param {ts.Node} node a template literal's part */
const isTagged = (node) => {
  let literal = node;
  while (!ts.isNoSubstitutionTemplateLiteral(literal) && !ts.isTemplateExpression(literal)) literal = literal.parent;
  return ts.isTaggedTemplateExpression(literal.parent) && literal.parent.template === literal;
};

/**
 * @param {string[]} files
 * @param {string[]} [unchecked]
 * @returns {Array<{ file: string, line: number, column: number, message: string, rule: string }>}
 */
export function checkUselessEscapes (files, unchecked = []) {
  /** @type {Array<{ file: string, line: number, column: number, message: string, rule: string }>} */
  const findings = [];
  for (const file of files) {
    const read = readRegexFile(file);
    if (!read) {
      unchecked.push(file);
      continue;
    }
    const { source } = read;
    const report = (/** @type {number} */ start, /** @type {Array<[number, string]>} */ found) => {
      for (const [offset, escaped] of found) {
        const { character, line } = source.getLineAndCharacterOfPosition(start + offset);
        findings.push({ column: character + 1, file, line: line + 1, message: `Unnecessary escape character: \\${escaped}.`, rule: 'no-useless-escape' });
      }
    };
    /** @param {ts.Node} node */
    const visit = (node) => {
      if (ts.isStringLiteral(node) && !ts.isJsxAttribute(node.parent)) {
        report(node.getStart(source), uselessStringEscapes(node.getText(source), false));
      } else if (ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
        if (!isTagged(node)) report(node.getStart(source), uselessStringEscapes(node.getText(source), true));
      } else if (node.kind === ts.SyntaxKind.RegularExpressionLiteral) {
        const text = node.getText(source);
        const slash = text.lastIndexOf('/');
        report(node.getStart(source) + 1, uselessRegexEscapes(text.slice(1, slash), text.slice(slash + 1)));
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return findings;
}
