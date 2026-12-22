// Experiment, not shipped: ESLint's no-invalid-regexp over TypeScript's parser, with ESLint's own
// copy of regexpp, whose messages it reports. Ported from ESLint 10.16.0's
// lib/rules/no-invalid-regexp.js (MIT, Copyright OpenJS Foundation and other contributors), with
// neostandard's options (none: no allowConstructorFlags). Only `RegExp(…)` and `new RegExp(…)`
// whose callee is the global `RegExp` itself (SourceCode#isGlobalReference), and only string
// literal arguments, as ESLint.

import ts from 'typescript';

import { readRegexFile, regexpp } from './misleading.mjs';

const VALID_FLAGS = 'dgimsuvy';
const validator = new regexpp.RegExpValidator();

/**
 * @param {string} pattern
 * @param {{ unicode: boolean, unicodeSets: boolean }} flags
 * @returns {string|undefined} regexpp's message
 */
const validate = (pattern, flags) => {
  try {
    validator.validatePattern(pattern, undefined, undefined, flags);
  } catch (err) {
    return /** @type {Error} */ (err).message;
  }
};

/**
 * ESLint's validateRegExpFlags and the pattern check after it.
 *
 * @param {string|undefined} pattern a string literal's value, if the first argument is one
 * @param {string|null} flags '' without a second argument, null when it is not a string literal
 * @returns {string|undefined}
 */
export function invalidRegexp (pattern, flags) {
  let left = flags;
  if (flags) for (const flag of VALID_FLAGS) left = /** @type {string} */ (left).replace(flag, '');
  const duplicates = typeof left === 'string' ? [...left].filter(flag => VALID_FLAGS.includes(flag)) : [];
  if (flags && flags.includes('u') && flags.includes('v')) return 'Regex \'u\' and \'v\' flags cannot be used together';
  if (duplicates.length) return `Duplicate flags ('${duplicates.join('')}') supplied to RegExp constructor`;
  if (left) return `Invalid flags supplied to RegExp constructor '${left}'`;
  if (pattern === undefined) return;
  if (flags !== null) return validate(pattern, { unicode: flags.includes('u'), unicodeSets: flags.includes('v') });
  return validate(pattern, { unicode: true, unicodeSets: false }) &&
    validate(pattern, { unicode: false, unicodeSets: true }) &&
    validate(pattern, { unicode: false, unicodeSets: false });
}

/** @param {ts.Node|undefined} node */
const skip = (node) => {
  let inner = node;
  while (inner && ts.isParenthesizedExpression(inner)) inner = inner.expression;
  return inner;
};

/**
 * @param {string[]} files
 * @param {string[]} [unchecked]
 * @returns {Array<{ file: string, line: number, column: number, message: string, rule: string }>}
 */
export function checkInvalidRegexp (files, unchecked = []) {
  /** @type {Array<{ file: string, line: number, column: number, message: string, rule: string }>} */
  const findings = [];
  for (const file of files) {
    const read = readRegexFile(file);
    if (!read) {
      unchecked.push(file);
      continue;
    }
    const { globals, source } = read;
    const global = new Set(globals.get('RegExp')?.references.map(reference => reference.identifier));
    /** @param {ts.Node} node */
    const visit = (node) => {
      if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
        const callee = skip(node.expression);
        if (callee && ts.isIdentifier(callee) && callee.text === 'RegExp' && global.has(callee)) {
          const args = node.arguments ?? ts.factory.createNodeArray();
          const [first, second] = args.map(arg => skip(arg));
          /** @type {string|null} */
          let flags = '';
          if (args.length >= 2) flags = second && ts.isStringLiteral(second) ? second.text : null;
          const message = invalidRegexp(first && ts.isStringLiteral(first) ? first.text : undefined, flags);
          if (message) {
            const { character, line } = source.getLineAndCharacterOfPosition(node.getStart(source));
            findings.push({ column: character + 1, file, line: line + 1, message: `${message}.`, rule: 'no-invalid-regexp' });
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return findings;
}
