// Copies the differential's fixtures and real corpus into a scratch polint project
// (node_modules renamed nm, which polint's workspace excludes) and writes the path map.
//
//   node copy-corpus.mjs <scratch project>/src

import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { fixtureCorpus, realCorpus, REPO_ROOT } from '../../tools/differential.js';

const destination = process.argv[2];
if (!destination) throw new Error('usage: node copy-corpus.mjs <scratch project>/src');
/** @type {Array<{ from: string, kind: string, to: string }>} */
const map = [];
for (const [kind, files] of /** @type {const} */ ([['fixtures', await fixtureCorpus()], ['real', await realCorpus()]])) {
  for (const file of files) {
    const absolute = path.isAbsolute(file) ? file : path.join(REPO_ROOT, file);
    const relative = path.relative(REPO_ROOT, absolute);
    const target = path.join(destination, kind, relative.replaceAll('node_modules', 'nm'));
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- scratch copy of a known corpus
    await mkdir(path.dirname(target), { recursive: true });
    await copyFile(absolute, target);
    map.push({ from: relative, kind, to: path.relative(destination, target) });
  }
}
// eslint-disable-next-line security/detect-non-literal-fs-filename -- scratch output path from the command line
await writeFile(path.join(destination, '..', 'corpus-map.json'), JSON.stringify(map));
process.stdout.write(`${map.length} files copied\n`);
