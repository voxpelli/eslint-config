// Experiment, not shipped: ESLint's no-useless-backreference over TypeScript's parser, with
// ESLint's own copy of regexpp. Ported from ESLint 10.16.0's lib/rules/no-useless-backreference.js
// (MIT, Copyright OpenJS Foundation and other contributors). Reads regex literals, and patterns
// passed to the global `RegExp` (misleading.mjs's readRegexFile), whose pattern and flags it takes
// as eslint-utils' getStringIfConstant does: a regex literal as `/pattern/flags`.

import ts from 'typescript';

import { readRegexFile, regexpp, staticValue } from './misleading.mjs';

const MESSAGES = {
  backward: 'which appears before in the same lookbehind.',
  disjunctive: 'which is in another alternative.',
  forward: 'which appears later in the pattern.',
  intoNegativeLookaround: 'which is in a negative lookaround.',
  nested: 'from within that group.',
};

const parser = new regexpp.RegExpParser();

/** @param {import('@eslint-community/regexpp').AST.Node} node */
const pathToRoot = (node) => {
  /** @type {import('@eslint-community/regexpp').AST.Node[]} */
  const path = [];
  for (let current = /** @type {import('@eslint-community/regexpp').AST.Node|null} */ (node); current; current = current.parent) path.push(current);
  return path;
};
/** @param {import('@eslint-community/regexpp').AST.Node} node */
const isLookaround = node => node.type === 'Assertion' && (node.kind === 'lookahead' || node.kind === 'lookbehind');

/**
 * ESLint's checkRegex: a message for each useless backreference.
 *
 * @param {string} pattern
 * @param {string} flags
 * @returns {string[]}
 */
export function uselessBackreferences (pattern, flags) {
  let ast;
  try {
    ast = parser.parsePattern(pattern, 0, pattern.length, { unicode: flags.includes('u'), unicodeSets: flags.includes('v') });
  } catch {
    return [];
  }
  /** @type {string[]} */
  const found = [];
  regexpp.visitRegExpAST(ast, {
    onBackreferenceEnter (bref) {
      const brefPath = pathToRoot(bref);
      const problems = [bref.resolved].flat().map((group) => {
        const groupPath = pathToRoot(group);
        if (brefPath.includes(group)) return { group, kind: /** @type {const} */ ('nested') };
        let index = brefPath.length - 1;
        let groupIndex = groupPath.length - 1;
        do {
          index--;
          groupIndex--;
        } while (brefPath[index] === groupPath[groupIndex]);
        const lowest = groupIndex + 1;
        const groupCut = groupPath.slice(0, lowest);
        const lookaround = groupPath.slice(lowest).find(node => isLookaround(node));
        const backward = lookaround?.type === 'Assertion' && lookaround.kind === 'lookbehind';
        if (groupCut.at(-1)?.type === 'Alternative') return { group, kind: /** @type {const} */ ('disjunctive') };
        if (!backward && bref.end <= group.start) return { group, kind: /** @type {const} */ ('forward') };
        if (backward && group.end <= bref.start) return { group, kind: /** @type {const} */ ('backward') };
        if (groupCut.some(node => isLookaround(node) && node.type === 'Assertion' && 'negate' in node && node.negate)) return { group, kind: /** @type {const} */ ('intoNegativeLookaround') };
        return false;
      });
      if (problems.length === 0 || problems.some(problem => !problem)) return;
      const defined = /** @type {Array<{ group: import('@eslint-community/regexpp').AST.CapturingGroup, kind: keyof typeof MESSAGES }>} */ (problems);
      const same = defined.filter(problem => problem.kind !== 'disjunctive');
      const [first, ...other] = same.length ? same : defined;
      if (!first) return;
      let otherGroups = '';
      if (other.length === 1) otherGroups = ' and another group';
      else if (other.length > 1) otherGroups = ` and other ${other.length} groups`;
      found.push(`Backreference '${bref.raw}' will be ignored. It references group '${first.group.raw}'${otherGroups} ${MESSAGES[first.kind]}`);
    },
  });
  return found;
}

/**
 * @param {string[]} files
 * @param {string[]} [unchecked]
 * @returns {Array<{ file: string, line: number, column: number, message: string, rule: string }>}
 */
export function checkBackreferences (files, unchecked = []) {
  /** @type {Array<{ file: string, line: number, column: number, message: string, rule: string }>} */
  const findings = [];
  for (const file of files) {
    const read = readRegexFile(file);
    if (!read) {
      unchecked.push(file);
      continue;
    }
    const { calls, resolved, source } = read;
    const report = (/** @type {ts.Node} */ node, /** @type {string[]} */ messages) => {
      const { character, line } = source.getLineAndCharacterOfPosition(node.getStart(source));
      for (const message of messages) findings.push({ column: character + 1, file, line: line + 1, message, rule: 'no-useless-backreference' });
    };
    /** getStringIfConstant: a regex literal as its text, a static string as itself. */
    const stringOf = (/** @type {ts.Node|undefined} */ node) => {
      const value = staticValue(node, resolved);
      if (!value) return;
      return 'regex' in value ? value.regex.getText(source) : value.value;
    };
    for (const call of calls) {
      const [patternNode, flagsNode] = call.arguments ?? [];
      const pattern = stringOf(patternNode);
      if (pattern !== undefined) report(call, uselessBackreferences(pattern, stringOf(flagsNode) || ''));
    }
    /** @param {ts.Node} node */
    const visit = (node) => {
      if (node.kind === ts.SyntaxKind.RegularExpressionLiteral) {
        const text = node.getText(source);
        const slash = text.lastIndexOf('/');
        report(node, uselessBackreferences(text.slice(1, slash), text.slice(slash + 1)));
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return findings;
}
