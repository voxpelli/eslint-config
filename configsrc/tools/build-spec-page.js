// Writes site/spec.html from SPEC.md (see tools/spec-page.js).
//
//   node tools/build-spec-page.js          write site/spec.html
//   node tools/build-spec-page.js --check  exit 1 if site/spec.html is out of date

import { readFile, writeFile } from 'node:fs/promises';

import { PAGE_PATH, renderSpecPage, SPEC_PATH } from './spec-page.js';

const page = renderSpecPage(await readFile(SPEC_PATH, 'utf8'));
if (process.argv.includes('--check')) {
  const current = await readFile(PAGE_PATH, 'utf8').catch(() => '');
  if (current !== page) {
    process.stderr.write('site/spec.html is out of date: run npm run build:site\n');
    process.exitCode = 1;
  }
} else {
  await writeFile(PAGE_PATH, page);
  process.stdout.write(`wrote ${PAGE_PATH}\n`);
}
