// The variants of a snippet that the sweeps check (ADR 0020): the same syntax tree, written another
// way. Used by tools/rule-tests.js (the ports) and experiments/scope/compare.mjs (the scope model).

import { Linter } from 'eslint';

// ESLint's own parser (espree), reached through its Linter, which reads the code as ESLint will.
const linter = new Linter();

/**
 * @param {string} code
 * @param {'module'|'script'} [sourceType] the original's, for a variant
 * @returns {{ ast: unknown, sourceType: 'module'|'script' }|undefined}
 */
export const parseJs = (code, sourceType) => {
  for (const type of sourceType ? [sourceType] : /** @type {const} */ (['module', 'script'])) {
    /** @type {unknown} */
    let ast;
    const messages = linter.verify(code, {
      languageOptions: { ecmaVersion: 'latest', sourceType: type },
      plugins: { sweep: { rules: { ast: { create: (context) => { ast = context.sourceCode.ast; return {}; } } } } },
      rules: { 'sweep/ast': 'error' },
    });
    if (ast && messages.every(message => !message.fatal)) return { ast, sourceType: type };
  }
};
/** @param {unknown} ast */
const shapeOf = ast => JSON.stringify(ast, (key, value) => (['comments', 'end', 'loc', 'parent', 'range', 'start', 'tokens'].includes(key) ? undefined : (typeof value === 'bigint' ? `${value}n` : value)));

/**
 * Every variant of the code with one expression in one or two pairs of parentheses whose
 * syntax tree is the original's.
 *
 * @param {string} code
 * @returns {string[]}
 */
export const parenVariants = (code) => {
  const parsed = parseJs(code);
  if (!parsed) return [];
  const shape = shapeOf(parsed.ast);
  /** @type {Set<string>} */
  const variants = new Set();
  /** @param {unknown} node */
  const visit = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const child of node) visit(child);
      return;
    }
    const { range, type } = /** @type {{ range?: [number, number], type?: string }} */ (node);
    if (range && type && (type.endsWith('Expression') || ['Identifier', 'Literal', 'TemplateLiteral'].includes(type))) {
      for (const depth of [1, 2]) {
        const variant = `${code.slice(0, range[0])}${'('.repeat(depth)}${code.slice(...range)}${')'.repeat(depth)}${code.slice(range[1])}`;
        const reparsed = parseJs(variant, parsed.sourceType);
        if (reparsed && shapeOf(reparsed.ast) === shape) variants.add(variant);
      }
    }
    for (const [key, child] of Object.entries(node)) if (!['comments', 'loc', 'parent', 'range', 'tokens'].includes(key)) visit(child);
  };
  visit(parsed.ast);
  return [...variants];
};

/**
 * Every variant of the code with ` /* c *\/ `, or a line comment and a line break, at one boundary
 * between two tokens whose syntax tree is the original's.
 *
 * @param {string} code
 * @returns {string[]}
 */
export const commentVariants = (code) => {
  const parsed = parseJs(code);
  if (!parsed) return [];
  const shape = shapeOf(parsed.ast);
  const tokens = /** @type {{ tokens?: Array<{ range: [number, number] }> }} */ (parsed.ast).tokens ?? [];
  /** @type {Set<string>} */
  const variants = new Set();
  for (const token of tokens.slice(0, -1)) {
    const at = token.range[1];
    for (const comment of [' /* c */ ', ' // c\n']) {
      const variant = `${code.slice(0, at)}${comment}${code.slice(at)}`;
      const reparsed = parseJs(variant, parsed.sourceType);
      if (reparsed && shapeOf(reparsed.ast) === shape) variants.add(variant);
    }
  }
  return [...variants];
};
