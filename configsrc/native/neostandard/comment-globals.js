// Written by hand: the globals a file declares in `/* global */` comments, for the two owners that
// read files with TypeScript's parser (scope.js and tsc.js). Ported, none imported, from ESLint
// 10.16.0's SourceCode#applyInlineConfig, normalizeConfigGlobal and ast-utils'
// getNameLocationInGlobalDirectiveComment (MIT, Copyright OpenJS Foundation and other
// contributors), and from @eslint/plugin-kit 0.7.3's ConfigCommentParser (parseDirective,
// #extractDirectiveComment, parseStringConfig; Apache-2.0, licence in
// scope/LICENSE-plugin-kit-Apache-2.0.txt). Changed from the originals: rewritten over
// TypeScript's comment ranges, and reduced to `global` and `globals` comments. scope/NOTICE.md.
//
// ESLint reads them only from block comments: `/* global a, b:writable, c:off -- why */` (or
// `globals`). A later comment overrides an earlier one, and `off` takes a configured global away.

import ts from 'typescript';

/**
 * @typedef {{ value: 'readonly'|'writable'|'off', at: number, comments: number[] }} CommentGlobal
 *   at: where ESLint reports the name (in its first comment); comments: the name's offset in each
 *   comment that declares it, in order (no-redeclare reports all but the first)
 */

/** A cheap test before walking the file's comments. */
const MAYBE = /\/\*\s*globals?(?:\s|\*\/)/u;
/** @eslint/plugin-kit's directivesPattern. */
const DIRECTIVE = /^([a-z]+(?:-[a-z]+)*)(?:\s|$)/u;

/**
 * ESLint's normalizeConfigGlobal: undefined for a value it rejects (a problem it reports).
 *
 * @param {string|null} value
 * @returns {'readonly'|'writable'|'off'|undefined}
 */
const normalize = (value) => {
  if (value === 'off') return 'off';
  if (value === 'true' || value === 'writeable' || value === 'writable') return 'writable';
  if (value === null || value === 'false' || value === 'readable' || value === 'readonly') return 'readonly';
};

/**
 * Every block comment of the file, from the trivia before each token.
 *
 * @param {ts.SourceFile} source
 * @returns {Array<{ pos: number, end: number }>}
 */
const blockComments = (source) => {
  const text = source.getFullText();
  /** @type {Map<number, { pos: number, end: number }>} */
  const found = new Map();
  /** @param {ts.Node} node */
  const visit = (node) => {
    if (node.kind === ts.SyntaxKind.JsxText || node.kind === ts.SyntaxKind.JsxTextAllWhiteSpaces) return;
    const children = node.getChildren(source);
    if (children.length === 0) {
      ts.forEachLeadingCommentRange(text, node.pos, (pos, end, kind) => {
        if (kind === ts.SyntaxKind.MultiLineCommentTrivia) found.set(pos, { end, pos });
      });
      return;
    }
    for (const child of children) visit(child);
  };
  visit(source);
  return [...found.values()].toSorted((a, b) => a.pos - b.pos);
};

/**
 * @param {ts.SourceFile} source
 * @returns {Map<string, CommentGlobal>} by name; at is where ESLint reports the name (its first comment)
 */
export function commentGlobals (source) {
  /** @type {Map<string, CommentGlobal>} */
  const globals = new Map();
  const text = source.getFullText();
  if (!MAYBE.test(text)) return globals;
  for (const { end, pos } of blockComments(source)) {
    const value = text.slice(pos + 2, end - 2);
    const justified = /\s-{2,}\s/u.exec(value);
    const directive = (justified ? value.slice(0, justified.index) : value).trim();
    const match = DIRECTIVE.exec(directive);
    if (!match || (match[1] !== 'global' && match[1] !== 'globals')) continue;
    const list = directive.slice(match[1].length).trim().replaceAll(/(?<!\s)\s*([:,])\s*/gu, '$1');
    for (const item of list.split(/\s|,+/u)) {
      if (!item) continue;
      const [name = '', setting = null] = item.split(':');
      const normalized = normalize(setting);
      if (!normalized) continue;
      // getNameLocationInGlobalDirectiveComment: the name's first match after "global".
      const pattern = new RegExp(`[\\s,]${name.replaceAll(/[$()*+.?[\\\]^{|}]/gu, '\\$&')}(?:$|[\\s,:])`, 'gu');
      pattern.lastIndex = value.indexOf('global') + 6;
      const found = pattern.exec(value);
      const at = pos + 2 + (found ? found.index + 1 : 0);
      const known = globals.get(name);
      if (known) {
        // A later comment overrides the value; one comment names a name once (parseStringConfig).
        known.value = normalized;
        if (known.comments.at(-1) !== at) known.comments.push(at);
        continue;
      }
      globals.set(name, { at, comments: [at], value: normalized });
    }
  }
  return globals;
}
