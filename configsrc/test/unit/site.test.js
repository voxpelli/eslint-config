import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';

import {
  inline, PAGE_PATH, renderBlocks, renderSpecPage, slug, SOURCE_BASE, SPEC_PATH,
} from '../../tools/spec-page.js';

describe('specification page', () => {
  it('is generated from the current SPEC.md (run npm run build:site)', async () => {
    const [spec, page] = await Promise.all([readFile(SPEC_PATH, 'utf8'), readFile(PAGE_PATH, 'utf8')]);
    assert.equal(page, renderSpecPage(spec));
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
});
