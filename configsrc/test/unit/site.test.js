import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';

import {
  inline, LANDING_PATH, PAGE_PATH, renderBlocks, renderSpecPage, slug, SOURCE_BASE, SPEC_PATH, VIEW_TRANSITION_CSS, VIEW_TRANSITION_SCRIPT,
} from '../../tools/spec-page.js';
import { HIGHLIGHT_CSS, HIGHLIGHT_VARS, highlight, highlightPage } from '../../tools/highlight.js';
import { insertTools, renderTools } from '../../tools/tools-section.js';

describe('specification page', () => {
  it('is generated from the current SPEC.md (run npm run build:site)', async () => {
    const [spec, page] = await Promise.all([readFile(SPEC_PATH, 'utf8'), readFile(PAGE_PATH, 'utf8')]);
    assert.equal(page, renderSpecPage(spec));
  });

  it('highlights the landing page code blocks (run npm run build:site)', async () => {
    const landing = await readFile(LANDING_PATH, 'utf8');
    assert.equal(landing, highlightPage(landing));
    assert.ok(landing.includes(HIGHLIGHT_CSS) && landing.includes(HIGHLIGHT_VARS), 'site/index.html: copy HIGHLIGHT_CSS and HIGHLIGHT_VARS from tools/highlight.js');
  });

  it('renders "Are we ConfigSrc yet?" from site/tools.json (run npm run build:site)', async () => {
    const landing = await readFile(LANDING_PATH, 'utf8');
    const data = JSON.parse(await readFile(new URL('../../site/tools.json', import.meta.url), 'utf8'));
    assert.equal(landing, insertTools(landing, data));
  });

  it('lists upstream issues and PRs under their tool', () => {
    const html = renderTools({ tools: [{ ecosystem: 'Python', files: 'ruff.toml', name: 'Ruff', note: 'n', status: 'native', upstream: [{ kind: 'pr', state: 'merged', title: 'Read <.config-src>', url: 'https://example.com/1' }] }] });
    assert.ok(html.includes('1 of 1 tools read'));
    assert.ok(html.includes('<a href="https://example.com/1">PR: Read &lt;.config-src&gt;</a> <span class="state">merged</span>'));
    assert.ok(renderTools({ tools: [] }).includes('Not yet'));
  });

  it('highlights tokens and escapes everything else', () => {
    assert.equal(highlight('version = 1 # x', 'toml'), '<span class="t-k">version</span> = <span class="t-n">1</span> <span class="t-c"># x</span>');
    assert.equal(highlight('"a<b" = "./c"', 'toml'), '<span class="t-k">&quot;a&lt;b&quot;</span> = <span class="t-s">&quot;./c&quot;</span>');
    assert.equal(highlight('const x = f(1);', 'js'), '<span class="t-k">const</span> x = <span class="t-f">f</span>(<span class="t-n">1</span>);');
    assert.equal(highlight('<b>', 'unknown'), '&lt;b&gt;');
    assert.equal(highlightPage(highlightPage('<pre data-lang="js"><code>let a</code></pre>')), '<pre data-lang="js"><code><span class="t-k">let</span> a</code></pre>');
  });

  it('keeps the anchors other documents link to', async () => {
    const { headings } = renderBlocks(await readFile(SPEC_PATH, 'utf8'));
    const ids = new Set(headings.map(heading => heading.id));
    for (const id of ['1-scope', '3-fields', '5-discovery', '6-limits', '7-errors']) assert.ok(ids.has(id), id);
  });

  it('renders the inline subset and escapes HTML', () => {
    assert.equal(slug('4.5 Plan'), '45-plan');
    assert.equal(
      inline('A `<b>` **MUST** see [ADR](docs/adr/README.md) & [x](#3-fields)'),
      `A <code>&lt;b&gt;</code> <strong><span class="kw">MUST</span></strong> see <a href="${SOURCE_BASE}docs/adr/README.md">ADR</a> &amp; <a href="#3-fields">x</a>`,
    );
  });

  it('refuses Markdown it does not support', () => {
    assert.throws(() => renderBlocks('# T\n\n> quote\n'), /Unsupported Markdown/);
    assert.throws(() => renderBlocks('# T\n\n[x](../outside.md)\n'), /Unsupported link target/);
  });

  it('shares its page transition verbatim with the landing page', async () => {
    // Both documents must opt in and name the same element, or the browser skips the morph.
    const landing = await readFile(new URL('../../site/index.html', import.meta.url), 'utf8');
    assert.ok(landing.includes(VIEW_TRANSITION_CSS), 'site/index.html: copy VIEW_TRANSITION_CSS from tools/spec-page.js');
    assert.ok(landing.includes(VIEW_TRANSITION_SCRIPT), 'site/index.html: copy VIEW_TRANSITION_SCRIPT from tools/spec-page.js');
  });
});
