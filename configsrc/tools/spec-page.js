// Renders SPEC.md as site/spec.html, so the specification has one source. Dependency-free:
// it handles exactly the Markdown that SPEC.md uses (headings, paragraphs, lists with one
// nested level, tables, fenced code, inline code, bold and links) and throws on anything it
// does not recognise rather than rendering it wrong. test/unit/site.test.js fails when the
// committed page is out of date.
//
// The command is tools/build-spec-page.js.

import { fileURLToPath } from 'node:url';

import { HIGHLIGHT_CSS, HIGHLIGHT_VARS, highlight } from './highlight.js';

const PACKAGE_ROOT = new URL('../', import.meta.url);
/** Where relative links in SPEC.md point: the files on the branch this prototype lives on. */
export const SOURCE_BASE = 'https://github.com/voxpelli/eslint-config/blob/claude/blissful-hopper-4yf5c5/configsrc/';
const KEYWORDS = /\b(?:MUST NOT|MUST|REQUIRED|SHOULD|MAY|OPTIONAL)\b/g;

/**
 * The page-to-page transition, shared verbatim with site/index.html (test/unit/site.test.js
 * keeps the two in step; BRAND.md, Motion). Same-origin cross-document View Transitions: the
 * blue hero is one surface that changes height while its content dissolves; everything else
 * cross-fades. Browsers without support, and readers who ask for reduced motion, get an
 * ordinary page load.
 */
export const VIEW_TRANSITION_CSS = `@media(prefers-reduced-motion:no-preference){
  @view-transition{navigation:auto}
  .hero{view-transition-name:hero}
  ::view-transition-group(hero){background:var(--blue);animation-duration:420ms;animation-timing-function:cubic-bezier(.2,.7,.2,1)}
  ::view-transition-old(hero),::view-transition-new(hero){height:100%;object-fit:none;object-position:top;animation-duration:300ms}
  ::view-transition-old(hero){animation-duration:160ms}
  ::view-transition-old(root),::view-transition-new(root){animation-duration:300ms;animation-timing-function:cubic-bezier(.2,.7,.2,1)}
}`;

/**
 * Keeps the hero transition to the case where the hero is on screen on both sides: not when
 * leaving from further down the page, arriving at a #fragment, or going back or forward
 * (where scroll is restored). Those get the plain cross-fade. The name comes back afterwards,
 * for the next navigation (a page restored from the back-forward cache keeps its styles).
 */
export const VIEW_TRANSITION_SCRIPT = `<script>
for (const [type, skip] of [['pageswap', (h) => h.getBoundingClientRect().bottom <= 0], ['pagereveal', () => location.hash || globalThis.navigation?.activation?.navigationType === 'traverse']]) {
  addEventListener(type, (e) => {
    const h = document.querySelector('.hero');
    if (!e.viewTransition || !h || !skip(h)) return;
    h.style.viewTransitionName = 'none';
    e.viewTransition.finished.finally(() => { h.style.viewTransitionName = ''; });
  });
}
</script>`;

/** @param {string} text */
const escapeHtml = (text) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

/**
 * GitHub's heading anchors: lower case, punctuation other than "-" removed, spaces to "-".
 *
 * @param {string} heading
 * @returns {string}
 */
export const slug = (heading) => heading.toLowerCase().replaceAll(/[^\p{L}\p{N}\s-]/gu, '').trim().replaceAll(/\s/g, '-');

/** @param {string} href */
function resolveHref (href) {
  if (href.startsWith('/') || href.includes('..')) throw new Error(`Unsupported link target in SPEC.md: ${href}`);
  return /^(?:https?:|#)/.test(href) ? href : `${SOURCE_BASE}${href}`;
}

/**
 * @param {string} text Markdown inline text
 * @returns {string} HTML
 */
export function inline (text) {
  // Split out code spans first: nothing inside them is formatted.
  return text.split(/(`[^`]+`)/).map(part => (part.startsWith('`') && part.endsWith('`') && part.length > 1
    ? `<code>${escapeHtml(part.slice(1, -1))}</code>`
    : escapeHtml(part)
      .replaceAll(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, href) => `<a href="${escapeHtml(resolveHref(href))}">${label}</a>`)
      .replaceAll(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replaceAll(KEYWORDS, keyword => `<span class="kw">${keyword}</span>`))).join('');
}

/**
 * @param {string} line a Markdown table row
 * @returns {string[]}
 */
const cells = (line) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map(cell => cell.trim().replaceAll('\\|', '|'));

/** @param {string} line */
const isBlank = (line) => line.trim() === '';

/**
 * @typedef Heading
 * @property {2|3} level
 * @property {string} id
 * @property {string} text
 */

/**
 * @param {string} markdown the contents of SPEC.md
 * @returns {{ title: string, status: string, body: string, headings: Heading[] }}
 */
export function renderBlocks (markdown) {
  const lines = markdown.replaceAll('\r\n', '\n').split('\n');
  /** @type {string[]} */
  const out = [];
  /** @type {Heading[]} */
  const headings = [];
  let title = '';
  let status = '';
  let index = 0;
  const peek = () => lines[index] ?? '';

  while (index < lines.length) {
    const line = peek();
    if (isBlank(line)) {
      index++;
      continue;
    }
    const heading = line.match(/^(#{1,3}) (.+)$/);
    if (heading?.[1] && heading[2]) {
      index++;
      const level = heading[1].length;
      if (level === 1) {
        title = heading[2];
        continue;
      }
      const id = slug(heading[2]);
      headings.push({ id, level: /** @type {2|3} */ (level), text: heading[2] });
      out.push(`<h${level} id="${id}"><a class="anchor" href="#${id}">${inline(heading[2])}</a></h${level}>`);
      continue;
    }
    if (line.startsWith('```')) {
      const language = line.slice(3).trim();
      index++;
      /** @type {string[]} */
      const code = [];
      while (index < lines.length && !peek().startsWith('```')) code.push(lines[index++] ?? '');
      if (index >= lines.length) throw new Error('Unterminated code fence in SPEC.md');
      index++;
      out.push(`<pre${language ? ` data-lang="${escapeHtml(language)}"` : ''}><code>${highlight(code.join('\n'), language)}</code></pre>`);
      continue;
    }
    if (line.startsWith('|')) {
      /** @type {string[]} */
      const rows = [];
      while (peek().startsWith('|')) rows.push(lines[index++] ?? '');
      const [head, separator, ...body] = rows;
      if (!head || !separator || !/^\|[\s|:-]+\|$/.test(separator.trim())) throw new Error(`Malformed table in SPEC.md near: ${head}`);
      const headings = cells(head);
      // data-label lets narrow screens show each row as a labelled card.
      out.push(`<div class="table"><table><thead><tr>${headings.map(cell => `<th>${inline(cell)}</th>`).join('')}</tr></thead><tbody>${
        body.map(row => `<tr>${cells(row).map((cell, column) => `<td data-label="${escapeHtml((headings[column] ?? '').replaceAll('`', ''))}">${inline(cell)}</td>`).join('')}</tr>`).join('')
      }</tbody></table></div>`);
      continue;
    }
    const listItem = /^(\d+\.|-) /;
    if (listItem.test(line)) {
      const ordered = /^\d/.test(line);
      /** @type {string[]} */
      const items = [];
      while (listItem.test(peek()) && /^\d/.test(peek()) === ordered) {
        const marker = /** @type {RegExpMatchArray} */ (peek().match(listItem))[0];
        let text = peek().slice(marker.length);
        index++;
        /** @type {string[]} */
        const nested = [];
        // Continuation lines and one nested bullet level, indented under the item.
        while (!isBlank(peek()) && /^\s+\S/.test(peek())) {
          const continuation = peek().trim();
          if (continuation.startsWith('- ')) nested.push(continuation.slice(2));
          else if (nested.length > 0) nested[nested.length - 1] += ` ${continuation}`;
          else text += ` ${continuation}`;
          index++;
        }
        items.push(`<li>${inline(text)}${nested.length > 0 ? `<ul>${nested.map(item => `<li>${inline(item)}</li>`).join('')}</ul>` : ''}</li>`);
      }
      out.push(ordered ? `<ol>${items.join('')}</ol>` : `<ul>${items.join('')}</ul>`);
      continue;
    }
    if (/^\s/.test(line) || line.startsWith('>') || line.startsWith('<')) throw new Error(`Unsupported Markdown in SPEC.md: ${line}`);
    /** @type {string[]} */
    const paragraph = [];
    while (!isBlank(peek()) && !/^(?:#|```|\||\d+\. |- )/.test(peek())) paragraph.push((lines[index++] ?? '').trim());
    const text = paragraph.join(' ');
    // The bold line right under the title is the document status.
    if (!status && out.length === 0 && /^\*\*[^*]+\*\*$/.test(text)) {
      status = text.slice(2, -2);
      continue;
    }
    out.push(`<p>${inline(text)}</p>`);
  }
  if (!title) throw new Error('SPEC.md has no title');
  return { body: out.join('\n'), headings, status, title };
}

/**
 * @param {Heading[]} headings
 * @returns {string}
 */
function tableOfContents (headings) {
  /** @type {string[]} */
  const out = [];
  let open = false;
  for (const heading of headings) {
    const link = `<a href="#${heading.id}">${inline(heading.text)}</a>`;
    if (heading.level === 2) {
      if (open) out.push('</ul></li>');
      open = false;
      const next = headings[headings.indexOf(heading) + 1];
      if (next?.level === 3) {
        out.push(`<li>${link}<ul>`);
        open = true;
      } else {
        out.push(`<li>${link}</li>`);
      }
    } else {
      out.push(`<li>${link}</li>`);
    }
  }
  if (open) out.push('</ul></li>');
  return `<ol class="toc">${out.join('')}</ol>`;
}

const ICON = '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M3 4h6l2 2v6H3z"/><path d="M13 12h8v8h-8z" fill="#fff"/><path d="M7 12v5h4" stroke-linecap="round"/><path d="M9.5 15l2 2-2 2" stroke-linecap="round"/></svg>';

/**
 * @param {string} markdown
 * @returns {string} the complete page
 */
export function renderSpecPage (markdown) {
  const { body, headings, status, title } = renderBlocks(markdown);
  return `<!DOCTYPE html>
<!-- Generated from SPEC.md by tools/build-spec-page.js. Edit SPEC.md, then run: npm run build:site -->
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>ConfigSrc specification · ${escapeHtml(status.split('·', 1)[0]?.trim() ?? '')}</title>
<meta name="description" content="${escapeHtml(title)}. ${escapeHtml(status)}.">
<meta name="claude:search" content="The ConfigSrc draft specification as a readable web page: manifest fields, reference rules, expansion, discovery, limits, errors, conformance and security, with a sticky table of contents. Same cobalt blue and white look as the ConfigSrc landing page.">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%231240e0' stroke-width='2' stroke-linejoin='round'%3E%3Cpath d='M3 4h6l2 2v6H3z'/%3E%3Cpath d='M13 12h8v8h-8z' fill='%231240e0'/%3E%3Cpath d='M7 12v5h4' stroke-linecap='round'/%3E%3Cpath d='M9.5 15l2 2-2 2' stroke-linecap='round'/%3E%3C/svg%3E">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600&family=JetBrains+Mono&family=Space+Grotesk:wght@600&display=swap" rel="stylesheet">
<style>
:root{color-scheme:light dark;
  --bg:light-dark(#ffffff,#0a0d18);--ink:light-dark(#0b0d12,#eef1fb);--soft:light-dark(#3b4253,#b6bdd3);
  --blue:light-dark(#1240e0,#2a4ff0);--link:light-dark(#1240e0,#7d97ff);--zone:light-dark(#eef2ff,#141a2e);
  ${HIGHLIGHT_VARS}
  --line:light-dark(#d5dcf5,#2a3352);--coral:light-dark(#e8452c,#ff6a4d);
  --display:'Space Grotesk',system-ui,sans-serif;--mono:'JetBrains Mono',ui-monospace,monospace}
*{box-sizing:border-box;min-width:0}
html{scroll-padding-top:80px}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.65 Inter,system-ui,sans-serif;overflow-x:clip}
a{color:var(--link)}
a:focus-visible{outline:2px solid var(--link);outline-offset:2px}
code,pre{font-family:var(--mono);font-size:14px}
code{overflow-wrap:anywhere;background:var(--zone);padding:1px 5px;border-radius:4px}
pre{overflow-x:auto;margin:0 0 16px;padding:16px 18px;background:var(--zone);border-radius:10px;line-height:1.55}
pre code{background:none;padding:0}
${HIGHLIGHT_CSS}
h1,h2,h3{font-family:var(--display);font-weight:600;margin:0}
h1{font-size:clamp(32px,4.6vw,48px);line-height:1.08;letter-spacing:-.02em;max-width:22ch}
h2{font-size:clamp(24px,3vw,30px);line-height:1.15;margin:48px 0 14px;padding-top:20px;border-top:2px solid var(--ink)}
h3{font-size:19px;line-height:1.25;margin:30px 0 10px}
h2 .anchor,h3 .anchor{color:inherit;text-decoration:none}
h2 .anchor:hover,h3 .anchor:hover{text-decoration:underline}
p,ul,ol{margin:0 0 14px}
li{margin-bottom:6px}
li ul{margin-top:6px}
.kw{font-size:.86em;font-weight:600;letter-spacing:.04em;color:var(--coral)}
header{position:sticky;top:0;z-index:5;background:var(--blue);color:#fff}
header .wrap{display:flex;align-items:center;gap:20px;padding:12px max(5vw,16px);flex-wrap:wrap;max-width:1240px;margin-inline:auto}
.brand{display:flex;align-items:center;gap:10px;font-family:var(--display);font-weight:600;font-size:20px;color:#fff;text-decoration:none}
header nav{display:flex;gap:18px;flex-wrap:wrap;margin-left:auto}
header nav a{color:#fff;text-decoration:none;font-size:15px;opacity:.92}
header nav a:hover{opacity:1;text-decoration:underline}
.hero{background:var(--blue);color:#fff;padding:clamp(24px,4vw,48px) max(5vw,16px) clamp(32px,5vw,56px)}
.hero .wrap{max-width:1240px;margin-inline:auto}
.flag{display:inline-block;margin-bottom:16px;padding:4px 12px;border:1px solid #ffffff80;border-radius:99px;font-size:14px}
.hero p{color:#e6ebff;max-width:64ch;margin:16px 0 0}
.hero a{color:#fff}
.layout{display:grid;grid-template-columns:minmax(0,16rem) minmax(0,1fr);gap:clamp(24px,4vw,64px);max-width:1240px;margin-inline:auto;padding:0 max(5vw,16px) 64px}
aside{position:sticky;top:72px;align-self:start;max-height:calc(100vh - 88px);overflow-y:auto;padding:32px 0 16px;font-size:14px}
aside h2{font-size:13px;letter-spacing:.06em;text-transform:uppercase;color:var(--soft);border:0;margin:0 0 10px;padding:0}
.toc,.toc ul{list-style:none;padding:0;margin:0}
.toc ul{padding-left:14px;margin-top:4px}
.toc li{margin:0 0 6px}
.toc a{color:var(--soft);text-decoration:none}
.toc a:hover{color:var(--link);text-decoration:underline}
article{max-width:78ch;padding-top:8px}
article > h2:first-child{border-top:0;margin-top:24px}
.table{overflow-x:auto;margin:0 0 18px}
table{border-collapse:collapse;width:100%;font-size:15px}
th,td{text-align:left;vertical-align:top;padding:8px 12px 8px 0;border-bottom:1px solid var(--line)}
th{font-weight:600;border-bottom:2px solid var(--ink)}
td:first-child{white-space:nowrap}
td code{overflow-wrap:normal}
footer{padding:32px max(5vw,16px);font-size:14px;color:var(--soft);border-top:1px solid var(--line)}
footer .wrap{max-width:1240px;margin-inline:auto;display:flex;gap:16px 32px;flex-wrap:wrap;justify-content:space-between}
@media(max-width:900px){
  .layout{grid-template-columns:minmax(0,1fr)}
  aside{position:static;max-height:none;padding-bottom:0;border-bottom:1px solid var(--line)}
  html{scroll-padding-top:16px}
  header{position:static}
  header nav{margin-left:0;gap:6px 16px}
  thead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
  table,tbody,tr,td{display:block}
  tr{padding:12px 0;border-bottom:1px solid var(--line)}
  td{border:0;padding:2px 0}
  td:first-child{font-weight:600;padding-bottom:6px;white-space:normal}
  td:not(:first-child)::before{content:attr(data-label) ": ";color:var(--soft);font-size:13px;font-weight:600}
}
${VIEW_TRANSITION_CSS}
</style>
${VIEW_TRANSITION_SCRIPT}
</head>
<body>
<header>
  <div class="wrap">
    <a class="brand" href="index.html" aria-label="ConfigSrc home">${ICON} ConfigSrc</a>
    <nav aria-label="Site">
      <a href="index.html">Overview</a>
      <a href="spec.html" aria-current="page">Specification</a>
      <a href="${SOURCE_BASE}conformance/README.md">Conformance corpus</a>
      <a href="${SOURCE_BASE}">GitHub</a>
    </nav>
  </div>
</header>
<div class="hero">
  <div class="wrap">
    <span class="flag">${inline(status)}</span>
    <h1>${inline(title)}</h1>
    <p>The executable truth is the conformance corpus that three independent implementations pass. Where this page and a fixture disagree, the fixture wins.</p>
  </div>
</div>
<div class="layout">
  <aside aria-labelledby="toc-title">
    <h2 id="toc-title">Contents</h2>
    <nav aria-label="Contents">${tableOfContents(headings)}</nav>
  </aside>
  <main>
    <article>
${body}
    </article>
  </main>
</div>
<footer>
  <div class="wrap">
    <span>Generated from <a href="${SOURCE_BASE}SPEC.md">SPEC.md</a>. The format is experimental and not frozen.</span>
    <span><a href="index.html">Overview</a> · <a href="${SOURCE_BASE}docs/adr/README.md">Decisions</a> · <a href="${SOURCE_BASE}ROADMAP.md">Roadmap</a></span>
  </div>
</footer>
</body>
</html>
`;
}

export const SPEC_PATH = fileURLToPath(new URL('SPEC.md', PACKAGE_ROOT));
export const PAGE_PATH = fileURLToPath(new URL('site/spec.html', PACKAGE_ROOT));
export const LANDING_PATH = fileURLToPath(new URL('site/index.html', PACKAGE_ROOT));
