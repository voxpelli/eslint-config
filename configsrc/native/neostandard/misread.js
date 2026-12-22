// Written by hand: a guard shared by the two owners that read files with TypeScript's parser
// (scope.js and tsc.js).
//
// TypeScript's parser (parseRightSideOfDot, 6.0.3) gives up on a member name when a line break
// follows the dot and the next line starts with two identifiers or keywords: `o.⏎f in x` becomes
// `o.<missing>; f in x`, with "Identifier expected." (1003). ESLint reads `o.f in x`. Every rule
// then sees the wrong tree, and some report valid code (no-undef reports `f`), so such a file is
// reported as unchecked instead (UPSTREAM.md U22). Other parse diagnostics, such as sloppy-mode
// octal literals, leave the tree as ESLint has it and do not count.

import ts from 'typescript';

/** TypeScript's "Identifier expected." */
const IDENTIFIER_EXPECTED = 1003;

/**
 * @param {ts.SourceFile} source
 * @returns {boolean} the file has a member access whose name TypeScript's parser left missing
 */
export function hasMisreadMember (source) {
  const { parseDiagnostics } = /** @type {{ parseDiagnostics?: ts.Diagnostic[] }} */ (/** @type {unknown} */ (source));
  if (!parseDiagnostics?.some(diagnostic => diagnostic.code === IDENTIFIER_EXPECTED)) return false;
  let found = false;
  /** @param {ts.Node} node */
  const visit = (node) => {
    if (found) return;
    // A missing name is an identifier with no text, which no name written can be.
    if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.name) && node.name.text === '') {
      found = true;
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}
