// Writes site/spec.html from SPEC.md (see tools/spec-page.js), and highlights the code blocks
// of site/index.html (see tools/highlight.js) and renders its tool status from site/tools.json
// (see tools/tools-section.js).
//
//   node tools/build-spec-page.js          write both pages
//   node tools/build-spec-page.js --check  exit 1 if either page is out of date

import { readFile, writeFile } from 'node:fs/promises';

import { highlightPage } from './highlight.js';
import { LANDING_PATH, PAGE_PATH, renderSpecPage, SPEC_PATH } from './spec-page.js';
import { insertTools } from './tools-section.js';

const TOOLS_PATH = new URL('../site/tools.json', import.meta.url);

const landing = await readFile(LANDING_PATH, 'utf8');
const pages = [
  { path: PAGE_PATH, content: renderSpecPage(await readFile(SPEC_PATH, 'utf8')), current: await readFile(PAGE_PATH, 'utf8').catch(() => '') },
  { path: LANDING_PATH, content: highlightPage(insertTools(landing, JSON.parse(await readFile(TOOLS_PATH, 'utf8')))), current: landing },
];

for (const { content, current, path } of pages) {
  if (process.argv.includes('--check')) {
    if (current !== content) {
      process.stderr.write(`${path} is out of date: run npm run build:site\n`);
      process.exitCode = 1;
    }
  } else if (current !== content) {
    await writeFile(path, content);
    process.stdout.write(`wrote ${path}\n`);
  }
}
