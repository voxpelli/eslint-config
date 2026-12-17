// A small, dependency-free syntax highlighter for the site's code blocks. It runs at build time,
// so the pages stay static: each token becomes a <span class="t-…">, and anything it does not
// recognize is escaped and left plain. It knows only the languages the site shows.

/** @typedef {'c' | 's' | 'k' | 'n' | 'p' | 'f' | 'h' | 'e'} TokenClass */
/** @typedef {[RegExp, TokenClass | ((match: string) => TokenClass | undefined)]} Rule */

/**
 * @param {string} text
 * @returns {string}
 */
export function escapeHtml (text) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

/**
 * @param {string} text
 * @returns {string}
 */
export function unescapeHtml (text) {
  return text.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&amp;', '&');
}

/**
 * @param {string[]} words
 * @returns {Set<string>}
 */
const set = words => new Set(words);

const KEYWORDS = {
  go: set(['func', 'return', 'if', 'err', 'nil', 'var', 'package', 'import', 'type', 'struct']),
  js: set(['const', 'let', 'await', 'async', 'function', 'return', 'export', 'import', 'from', 'default', 'new']),
  rust: set(['let', 'fn', 'mut', 'pub', 'use', 'impl', 'match', 'return', 'struct']),
};

/**
 * @param {Set<string>} keywords
 * @returns {Rule[]}
 */
const cLike = keywords => [
  [/\/\/[^\n]*/y, 'c'],
  [/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/y, 's'],
  [/\b\d+(?:\.\d+)?\b/y, 'n'],
  [/[a-z_]\w*(?=\s*\()/iy, 'f'],
  [/[a-z_]\w*/iy, word => (keywords.has(word) ? 'k' : undefined)],
];

/** @type {Record<string, Rule[]>} */
const RULES = {
  console: [
    [/^\$(?= )/my, 'p'],
    [/(?<=^\$ )[^\n]*/my, 'f'],
    [/^status:/my, 'k'],
    [/\b[A-Z][A-Z_]{3,}\b/y, 'e'],
    [/\(exit \d+\)/y, 'c'],
  ],
  go: cLike(KEYWORDS.go),
  js: cLike(KEYWORDS.js),
  rust: cLike(KEYWORDS.rust),
  toml: [
    [/#[^\n]*/y, 'c'],
    [/^\[[^\]\n]*\]/my, 'h'],
    [/"(?:[^"\\\n]|\\.)*"(?=\s*=)/y, 'k'],
    [/"(?:[^"\\\n]|\\.)*"|'[^'\n]*'/y, 's'],
    [/^[a-z_][\w.-]*(?=\s*=)/imy, 'k'],
    [/\b(?:true|false)\b/y, 'n'],
    [/\b\d+\b/y, 'n'],
  ],
};

/**
 * Highlight plain source text; the result is HTML.
 *
 * @param {string} code
 * @param {string} language
 * @returns {string}
 */
export function highlight (code, language) {
  const rules = RULES[language];
  if (!rules) return escapeHtml(code);
  let out = '';
  let plain = '';
  let index = 0;
  while (index < code.length) {
    let matched = false;
    for (const [pattern, kind] of rules) {
      pattern.lastIndex = index;
      const match = pattern.exec(code);
      if (!match || match[0] === '') continue;
      const cls = typeof kind === 'function' ? kind(match[0]) : kind;
      if (cls) {
        out += escapeHtml(plain) + `<span class="t-${cls}">${escapeHtml(match[0])}</span>`;
        plain = '';
      } else {
        plain += match[0];
      }
      index += match[0].length;
      matched = true;
      break;
    }
    if (!matched) plain += code[index++];
  }
  return out + escapeHtml(plain);
}

/**
 * Re-highlight every <pre data-lang="…"><code>…</code></pre> in an HTML page. Idempotent: the
 * existing markup inside each block is stripped first.
 *
 * @param {string} html
 * @returns {string}
 */
export function highlightPage (html) {
  return html.replaceAll(
    /(<pre data-lang="([a-z]+)"><code>)([\s\S]*?)(<\/code><\/pre>)/g,
    (_whole, open, language, body, close) => open + highlight(unescapeHtml(body.replaceAll(/<[^>]+>/g, '')), language) + close,
  );
}

export const HIGHLIGHT_CSS = '.t-c{color:var(--hl-c)}.t-s{color:var(--hl-s)}.t-k{color:var(--hl-k)}.t-n{color:var(--hl-n)}.t-f{color:var(--hl-f)}.t-h{color:var(--hl-k);font-weight:600}.t-p{color:var(--hl-c);user-select:none}.t-e{color:var(--hl-n);font-weight:600}';

export const HIGHLIGHT_VARS = '--hl-c:light-dark(#5f6880,#8b93ab);--hl-s:light-dark(#0f7a4a,#6fd3a0);--hl-k:light-dark(#1240e0,#8aa2ff);--hl-n:light-dark(#c2361f,#ff8a73);--hl-f:light-dark(#7a2fb8,#d2a8ff);';
