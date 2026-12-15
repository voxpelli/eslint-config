// Copies the shadow guard into every port that needs one.
//
// The guard answers "is this name bound locally here?" syntactically: a parameter, var,
// let/const, function, class, catch parameter or for-in/of declaration of the name in an
// enclosing scope, or a top-level declaration or import in the file. Several ports need it
// (a call to Boolean, String or Function only means the global when nothing shadows it), and
// ast-grep cannot share it: a utility in utilDirs does not see the calling rule's metavariables
// (checked on 0.51.4), so each port carries a local copy in its own `utils`.
//
// The source is the block in no-global-assign, the port the guard was written and measured for.
// A copy is the text between two marker comments in a port's `utils`:
//
//   # shadow-guard: begin Boolean     the guard for one fixed name, under utils.shadowed-boolean
//   # shadow-guard: begin $G          the guard for the rule's $G metavariable, under utils.shadowed
//   # shadow-guard: end
//
// The rule then uses `not: { matches: shadowed-boolean }`. A guard for `undefined` also accepts
// the `undefined` node kind, which tree-sitter uses for that name instead of identifier.
//
//   node native/tools/shadow-guard.js           rewrite every copy that is out of date
//   node native/tools/shadow-guard.js --check   exit 1 if a copy is out of date

import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { parse as parseYaml, stringify } from 'yaml';

const NATIVE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = path.join(NATIVE_DIR, 'neostandard/rules/no-global-assign/no-global-assign.yml');
const SEARCHED = ['neostandard/rules', 'neostandard/candidates'];
const BLOCK = /^( *)# shadow-guard: begin (\S+)(?: [^\n]*)?\n[\s\S]*?^\1# shadow-guard: end\n/gm;

/** @param {string} name the bound name, or "$G" */
function utilName (name) {
  return name === '$G' ? 'shadowed' : `shadowed-${name.toLowerCase()}`;
}

/**
 * @param {unknown} guard the source guard, written for $G
 * @param {string} name
 */
function guardFor (guard, name) {
  if (name === '$G') return guard;
  if (!/^\w+$/.test(name)) throw new Error(`shadow-guard: not a plain name: ${name}`);
  let json = JSON.stringify(guard).replaceAll('"pattern":"$G"', `"regex":"^${name}$"`);
  if (name === 'undefined') {
    json = json
      .replaceAll('{"kind":"identifier"}', '{"any":[{"kind":"identifier"},{"kind":"undefined"}]}')
      .replaceAll('"kind":"identifier",', '"any":[{"kind":"identifier"},{"kind":"undefined"}],');
  }
  return JSON.parse(json);
}

/**
 * @param {string} text a port's YAML
 * @param {unknown} guard
 */
function fill (text, guard) {
  return text.replaceAll(BLOCK, (block, /** @type {string} */ indent, /** @type {string} */ name) => {
    const [begin] = block.split('\n', 1);
    const body = stringify({ [utilName(name)]: guardFor(guard, name) }, { lineWidth: 0 })
      .trimEnd().split('\n').map(line => `${indent}${line}`).join('\n');
    return `${begin}\n${body}\n${indent}# shadow-guard: end\n`;
  });
}

const { values } = parseArgs({ options: { check: { type: 'boolean' } } });
const guard = parseYaml(await readFile(SOURCE, 'utf8')).utils?.shadowed;
if (!guard) throw new Error('shadow-guard: no utils.shadowed in no-global-assign');
/** @type {string[]} */
const changed = [];
let copies = 0;
for (const dir of SEARCHED) {
  for (const entry of await readdir(path.join(NATIVE_DIR, dir), { recursive: true })) {
    const file = path.join(NATIVE_DIR, dir, entry);
    if (!file.endsWith('.yml') || file === SOURCE) continue;
    const text = await readFile(file, 'utf8');
    if (!text.includes('# shadow-guard: begin')) continue;
    const filled = fill(text, guard);
    copies++;
    if (filled === text) continue;
    changed.push(path.relative(NATIVE_DIR, file));
    if (!values.check) await writeFile(file, filled);
  }
}
if (values.check && changed.length > 0) {
  process.stderr.write(`shadow-guard: out of date (run node tools/shadow-guard.js): ${changed.join(', ')}\n`);
  process.exitCode = 1;
} else {
  process.stdout.write(`shadow-guard: ${copies} ${copies === 1 ? 'copy' : 'copies'}, ${values.check ? 'up to date' : `${changed.length} rewritten`}\n`);
}
