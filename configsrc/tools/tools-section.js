// Renders the landing page's "Are we ConfigSrc yet?" section from site/tools.json, between the
// <!--tools:start--> and <!--tools:end--> markers of site/index.html (npm run build:site).

import { escapeHtml } from './highlight.js';

/** @typedef {{ kind: 'issue' | 'pr', title: string, url: string, state: 'open' | 'merged' | 'closed' }} UpstreamLink */
/** @typedef {{ name: string, ecosystem: string, files: string, status: 'native' | 'sync' | 'proposed' | 'none', note: string, upstream: UpstreamLink[] }} Tool */

const STATUS = {
  'native': 'Reads .config-src',
  none: 'Not yet',
  proposed: 'Adapter proposed',
  sync: 'Via configsrc sync',
};

const KIND = { issue: 'Issue', pr: 'PR' };

/**
 * @param {Tool} tool
 * @returns {string}
 */
function card (tool) {
  const upstream = tool.upstream.length === 0
    ? '<p class="up none">No upstream issue or PR about adoption yet</p>'
    : `<ul class="up">${tool.upstream.map(link => `<li><a href="${escapeHtml(link.url)}">${KIND[link.kind]}: ${escapeHtml(link.title)}</a> <span class="state">${escapeHtml(link.state)}</span></li>`).join('')}</ul>`;
  return `<li class="tool ${tool.status}">` +
    `<div class="head"><h3>${escapeHtml(tool.name)}</h3><span class="badge">${STATUS[tool.status]}</span></div>` +
    `<p class="meta">${escapeHtml(tool.ecosystem)} · <code>${escapeHtml(tool.files)}</code></p>` +
    `<p>${escapeHtml(tool.note)}</p>${upstream}</li>`;
}

/**
 * @param {{ tools: Tool[] }} data
 * @returns {string}
 */
export function renderTools (data) {
  const native = data.tools.filter(tool => tool.status === 'native').length;
  const lead = native === 0
    ? 'Not yet: no tool reads <code>.config-src</code> itself, so <code>configsrc sync</code> writes each tool\'s own config file.'
    : `${native} of ${data.tools.length} tools read <code>.config-src</code> themselves. For the others, <code>configsrc sync</code> writes the tool's own config file.`;
  return `<p class="lede">${lead} Issues and pull requests filed with a tool will be listed under it.</p>\n` +
    `    <ul class="tools">${data.tools.map(tool => card(tool)).join('')}</ul>`;
}

/**
 * @param {string} html
 * @param {{ tools: Tool[] }} data
 * @returns {string}
 */
export function insertTools (html, data) {
  const start = '<!--tools:start-->';
  const end = '<!--tools:end-->';
  const from = html.indexOf(start);
  const to = html.indexOf(end);
  if (from === -1 || to < from) throw new Error('site/index.html: missing the tools markers');
  return html.slice(0, from + start.length) + '\n    ' + renderTools(data) + '\n    ' + html.slice(to);
}
