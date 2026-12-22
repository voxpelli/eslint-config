// Written by hand: a guard shared by the two owners that read files with TypeScript's parser
// (scope.js and tsc.js).
//
// TypeScript's parser (parseRightSideOfDot, 6.0.3) gives up on a member name when a line break
// follows the dot and the next line starts with two identifiers or keywords: `o.⏎f in x` becomes
// `o.<missing>; f in x`, with "Identifier expected." (1003). ESLint reads `o.f in x`. Every rule
// then sees the wrong tree, and some report valid code (no-undef reports `f`), so such a file is
// reported as unchecked instead (UPSTREAM.md U22). Other parse diagnostics, such as sloppy-mode
// octal literals, leave the tree as ESLint has it and do not count; the owners' evidence fails on
// any diagnostic outside HARMLESS (tools/owner-evidence.js).

import ts from 'typescript';

/** TypeScript's "Identifier expected." */
const IDENTIFIER_EXPECTED = 1003;

/**
 * Parse diagnostics on JavaScript that ESLint accepts, measured to leave the tree as ESLint has
 * it: sloppy-mode octal literals and escapes, and decimals with a leading zero (`09`).
 */
export const HARMLESS = new Set([
  1121, // Octal literals are not allowed.
  1487, // Octal escape sequences are not allowed.
  1489, // Decimals with leading zeros are not allowed.
]);

/** The diagnostics a misread member name brings: the name missing, then what follows read anew. */
export const OF_MISREAD = new Set([
  IDENTIFIER_EXPECTED,
  1005, // '{0}' expected.
  1128, // Declaration or statement expected.
]);

/**
 * @param {ts.SourceFile} source
 * @returns {ts.Diagnostic[]}
 */
export const parseDiagnostics = source => /** @type {{ parseDiagnostics?: ts.Diagnostic[] }} */ (/** @type {unknown} */ (source)).parseDiagnostics ?? [];

/**
 * @param {ts.SourceFile} source
 * @returns {ts.PropertyAccessExpression|undefined} the first member access whose name TypeScript's
 *   parser left missing
 */
export function misreadMember (source) {
  if (!parseDiagnostics(source).some(diagnostic => diagnostic.code === IDENTIFIER_EXPECTED)) return;
  /** @type {ts.PropertyAccessExpression|undefined} */
  let found;
  /** @param {ts.Node} node */
  const visit = (node) => {
    if (found) return;
    // A missing name is an identifier with no text, which no name written can be.
    if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.name) && node.name.text === '') {
      found = node;
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/**
 * @param {ts.SourceFile} source
 * @returns {boolean}
 */
export const hasMisreadMember = source => misreadMember(source) !== undefined;

/**
 * What to tell the user about a file an owner left unchecked.
 *
 * @param {string} name the file, as it is to be shown
 * @param {string} text its content
 * @param {string} who 'could not check' or 'TypeScript could not check'
 * @returns {string}
 */
export function uncheckedMessage (name, text, who) {
  const deep = `${name}: ${who} this file (stack overflow on deep nesting, UPSTREAM.md U19)`;
  /** @type {ts.SourceFile} */
  let source;
  /** @type {ts.PropertyAccessExpression|undefined} */
  let member;
  try {
    source = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
    member = misreadMember(source);
  } catch (error) {
    if (error instanceof RangeError) return deep;
    throw error;
  }
  if (!member) return deep;
  const { character, line } = source.getLineAndCharacterOfPosition(member.expression.end);
  return `${name}:${line + 1}:${character + 1}: ${who} this file: TypeScript's parser misreads the member name after this dot, on the next line (UPSTREAM.md U22); put the name on the dot's line`;
}
