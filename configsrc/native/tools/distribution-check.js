// End-to-end check of the three distributions through the real ConfigSrc CLI and the real
// engines. Four temporary projects bind the distributions the way an installed package
// would be bound (a directory symlinked into the project, trusted with --allow-read):
//
//   base     extends neostandard-native
//   layer    extends voxpelli-native, which extends voxpelli-nostyle-native (ADR 0018)
//   nested   extends voxpelli-native and replaces only eslint.config.js: dprint.json and
//            sgconfig.yml come from voxpelli-native, tsconfig.json through three manifests
//   nostyle  extends voxpelli-nostyle-native: no dprint.json, the root's ast-grep ports by path
//
// Each project gets `configsrc sync`, then every engine runs on the same sample file, and
// the findings must show the layer's own policy. Exits non-zero on the first failure.
//
//   node native/tools/distribution-check.js

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile,
} from 'node:fs/promises';

import ts from 'typescript';

import { CODES as NO_UNDEF_CODES } from '../neostandard/tsc.js';
import { NATIVE_DIR, REPO_ROOT } from './differential.js';

const run = promisify(execFile);
const CLI = path.join(NATIVE_DIR, '../bin/configsrc.js');
const BIN = {
  astGrep: path.join(NATIVE_DIR, 'node_modules/.bin/ast-grep'),
  dprint: path.join(NATIVE_DIR, 'node_modules/.bin/dprint'),
  eslint: path.join(REPO_ROOT, 'node_modules/eslint/bin/eslint.js'),
  tsc: path.join(REPO_ROOT, 'node_modules/typescript/bin/tsc'),
};

// One file with something for each engine and each policy difference:
//   "a"; (semicolon)         dprint: neostandard removes it, voxpelli keeps it
//   const q = { 'a': a }      object-shorthand: ast-grep in neostandard-native; voxpelli
//                             (avoidQuotes) does not report it
//   const r = { a: a }        object-shorthand in both; in voxpelli-native through a layer port
//                             that rebinds neostandard-native's port (ADR 0013)
//   const m = { 'm' () {} }   object-shorthand--literal-method: only voxpelli (avoidQuotes)
//   if (1 === n)              yoda: ast-grep in both layers
//   n = 2 on a const          no-const-assign: the scope owner in neostandard-native, tsc in voxpelli
//   export const s = "s"      @stylistic/quotes: a "formatted" port, which voxpelli-native
//                             inherits on a measurement of its own dprint output
const SAMPLE = `const a = 1;
const n = Number(process.argv[2]);
export const q = { 'a': a };
export const r = { a: a };
export const m = { 'm' () { return a; } };
if (1 === n) process.stdout.write('one');
n = 2;
export const s = "s";
if (n > 3)
  process.stdout.write('many');
`;

// The layer moves rules out of ESLint only where the other engines run (ADR 0014):
//   typed.ts             ast-grep never reads TypeScript, so ESLint must still report yoda
//   test/unused.test.js  voxpelli configures no-unused-expressions differently in tests
//                        (mocha), so the rule stays in ESLint and ast-grep must not report it
// neostandard-native's TypeScript owner, neostandard/tsc.js (ADR 0022, ADR 0025), must report the
// undefined names, including a top-level var of another file (ESLint lints each file alone), and
// nothing ESLint's no-undef accepts: a JSDoc type, a typeof operand, a builtin ESLint declares
// (hasOwnProperty).
// TypeScript's own catalogue: every value-name diagnostic, which the checker must all list.
const NAME_DIAGNOSTICS = Object.values(/** @type {Record<string, { code: number, category: number, message: string }>} */ (Reflect.get(ts, 'Diagnostics')))
  .filter(diagnostic => diagnostic.category === ts.DiagnosticCategory.Error && /^(?:Cannot find name '|No value exists in scope|'\{0\}' only refers to a type, but is being used as a value)/.test(diagnostic.message))
  .map(diagnostic => diagnostic.code);

// neostandard-native's scope owner, neostandard/scope.js (ADR 0024), must report each of its rules
// with ESLint's message and position, while ESLint has turned them off.
const BASE_FILES = {
  'scoped.js': 'let never = 1\nvar twice = 1\nvar twice = 2\nexport const early = later\nconst later = 1\nexport default [never, twice]\n',
  // Deep enough to overflow TypeScript's parser (1,000 nested functions) and its checker (a
  // 3,000-long member chain): both owners must name them as unchecked, exit 2, and still check
  // the files between them (UPSTREAM U19).
  'deep-parse.js': `${'function f () {\n'.repeat(1000)}let a; a = 1; return a\n${'}\n'.repeat(1000)}`,
  'deep-check.js': `export const x = a${'.b'.repeat(3000)}\n`,
  // A kind ESLint keeps every rule for (ADR 0016): both commands must skip it.
  'unmeasured.ts': 'let never = missingToo\nexport default never\n',
  'other.js': 'var fromOtherFile = 1\nglobalThis.fromGlobalThis = 1\n',
  // no-this-before-super, through the same checker: reported in a derived class, not in one that
  // extends null, which ESLint does not take as derived.
  'derived.js': 'class Base {}\nexport class Early extends Base { constructor () { this.a = 1; super() } }\nexport class Nothing extends null { constructor () { this.a = 1 } }\n',
  'undef.js': "/** @type {NotAValue} */\nexport const u = typeof gone === 'undefined' && hasOwnProperty.call({}, 'x')\nexport const v = [missing, fromOtherFile, fromGlobalThis]\n",
};

const LAYER_FILES = {
  'typed.ts': "const n = Number(process.argv[2]);\nif (1 === n) process.stdout.write('one');\nexport {};\n",
  'test/unused.test.js': 'const a = { b: 1 };\na.b;\n',
  // The layers keep the scope owner's rules in ESLint (ADR 0024).
  'scoped.js': 'let never = 1;\nexport default never;\n',
};

/**
 * @param {string} file
 * @param {string[]} args
 * @param {string} cwd
 * @returns {Promise<{ code: number, out: string, stdout: string, err: string }>} out is stdout and stderr together
 */
async function exec (file, args, cwd) {
  const command = file.endsWith('.js') || file.endsWith('tsc') ? process.execPath : file;
  const argv = command === file ? args : [file, ...args];
  try {
    const { stderr, stdout } = await run(command, argv, { cwd, maxBuffer: 64 * 1024 * 1024 });
    return {
      code: 0, err: stderr, out: stdout + stderr, stdout,
    };
  } catch (err) {
    const failure = /** @type {{ code: number, stdout: string, stderr: string }} */ (err);
    return {
      code: failure.code, err: failure.stderr, out: `${failure.stdout}${failure.stderr}`, stdout: failure.stdout,
    };
  }
}

/**
 * @param {string} root
 * @param {string} name
 * @param {string} manifest
 * @param {Record<string, string>} [files]
 * @returns {Promise<string>}
 */
async function project (root, name, manifest, files = {}) {
  const dir = path.join(root, name);
  await mkdir(path.join(dir, 'node_modules/native'), { recursive: true });
  await symlink(path.join(NATIVE_DIR, 'neostandard'), path.join(dir, 'node_modules/native/neostandard'));
  await symlink(path.join(NATIVE_DIR, 'voxpelli'), path.join(dir, 'node_modules/native/voxpelli'));
  await symlink(path.join(NATIVE_DIR, 'voxpelli-nostyle'), path.join(dir, 'node_modules/native/voxpelli-nostyle'));
  // What a real project would install for the layer's tsconfig.json ("types": ["node"]).
  await mkdir(path.join(dir, 'node_modules/@types'), { recursive: true });
  await symlink(path.join(REPO_ROOT, 'node_modules/@types/node'), path.join(dir, 'node_modules/@types/node'));
  await writeFile(path.join(dir, 'package.json'), `{ "name": "${name}", "private": true, "type": "module" }\n`);
  await writeFile(path.join(dir, '.config-src'), manifest);
  await writeFile(path.join(dir, 'sample.js'), SAMPLE);
  for (const [file, content] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(dir, file)), { recursive: true });
    await writeFile(path.join(dir, file), content);
  }
  const sync = await exec(CLI, ['sync', '--allow-read', NATIVE_DIR], dir);
  assert.equal(sync.code, 0, `${name}: configsrc sync failed\n${sync.out}`);
  const check = await exec(CLI, ['check', '--allow-read', NATIVE_DIR], dir);
  assert.equal(check.code, 0, `${name}: configsrc check failed after sync\n${check.out}`);
  return dir;
}

/**
 * @param {string} dir
 * @returns {Promise<{ eslint: string[], astGrep: string[], astGrepAt: string[], dprint: string, tsc: string[], tscOut: string }>}
 */
async function engines (dir) {
  const eslint = await exec(BIN.eslint, ['--format', 'json', 'sample.js'], dir);
  const eslintRules = JSON.parse(eslint.out.slice(eslint.out.indexOf('[')))[0].messages.map((/** @type {{ ruleId: string }} */ message) => message.ruleId);
  const astGrep = await exec(BIN.astGrep, ['scan', '--json=stream', 'sample.js'], dir);
  const astGrepMatches = astGrep.out.split('\n').filter(line => line.startsWith('{')).map(line => JSON.parse(line));
  const astGrepRules = astGrepMatches.map(match => match.ruleId);
  const hasTsconfig = await readFile(path.join(dir, 'tsconfig.json'), 'utf8').then(() => true, () => false);
  const tsc = hasTsconfig ? await exec(BIN.tsc, ['--pretty', 'false'], dir) : { out: '' };
  // Last, because it rewrites sample.js in place. A distribution without dprint.json has none.
  const hasDprint = await readFile(path.join(dir, 'dprint.json'), 'utf8').then(() => true, () => false);
  if (hasDprint) {
    const formatted = await exec(BIN.dprint, ['fmt', 'sample.js'], dir);
    assert.equal(formatted.code, 0, `${dir}: dprint failed\n${formatted.out}`);
  }
  const dprint = { out: hasDprint ? await readFile(path.join(dir, 'sample.js'), 'utf8') : '' };
  return {
    astGrep: [...new Set(astGrepRules)].toSorted(),
    astGrepAt: astGrepMatches.map(match => `${match.ruleId}:${match.range.start.line + 1}`).toSorted(),
    dprint: dprint.out,
    eslint: [...new Set(eslintRules)].toSorted(),
    // Only sample.js's diagnostics: the layer project has more files.
    tsc: [...new Set(tsc.out.split('\n').filter(line => line.startsWith('sample.js')).join('\n').match(/TS\d+/g))].toSorted(),
    tscOut: tsc.out,
  };
}

const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'configsrc-native-')));
try {
  const baseDir = await project(root, 'base', 'version = 1\nroot = true\nextends = "./node_modules/native/neostandard/.config-src"\n', BASE_FILES);
  const base = await engines(baseDir);
  const undefEslint = await exec(BIN.eslint, ['--format', 'json', 'undef.js', 'derived.js'], baseDir);
  const undefEslintRules = new Set(JSON.parse(undefEslint.out.slice(undefEslint.out.indexOf('['))).flatMap((/** @type {{ messages: Array<{ ruleId: string }> }} */ result) => result.messages.map(message => message.ruleId)));
  const undefChecker = await exec(path.join(baseDir, 'node_modules/native/neostandard/tsc.js'), ['undef.js', 'other.js', 'unmeasured.ts', 'derived.js'], baseDir);
  const scopedEslint = await exec(BIN.eslint, ['--format', 'json', 'scoped.js'], baseDir);
  const scopedEslintRules = new Set(JSON.parse(scopedEslint.out.slice(scopedEslint.out.indexOf('[')))[0].messages.map((/** @type {{ ruleId: string }} */ message) => message.ruleId));
  const scopeChecker = await exec(path.join(baseDir, 'node_modules/native/neostandard/scope.js'), ['scoped.js', 'unmeasured.ts'], baseDir);
  // sample.js, as dprint left it (which moves lines, so the position is not checked).
  const scopeSample = await exec(path.join(baseDir, 'node_modules/native/neostandard/scope.js'), ['sample.js'], baseDir);
  const tscDeep = await exec(path.join(baseDir, 'node_modules/native/neostandard/tsc.js'), ['deep-parse.js', 'derived.js', 'deep-check.js'], baseDir);
  const scopeDeep = await exec(path.join(baseDir, 'node_modules/native/neostandard/scope.js'), ['deep-parse.js', 'scoped.js', 'deep-check.js'], baseDir);
  // TypeScript's comments are the tsc owner's disables (ADR 0022): pinned here, as the owner's
  // evidence neutralizes them (ESLint runs with inline config off there). Outside the base project,
  // so no other check sees the file.
  const suppressedDir = await mkdtemp(path.join(root, 'suppressed-'));
  await writeFile(path.join(suppressedDir, 'ts-ignored.js'), 'export const shown = notDefined\n// @ts-ignore\nexport const hidden = alsoNotDefined\n');
  await writeFile(path.join(suppressedDir, 'unused.js'), 'const kept = 1\nconst dropped = 2\nexport default kept\n');
  // JSX, which neostandard does not parse in .js (so no corpus has it): refereed by ESLint 10 with
  // JSX turned on, which reports only the tag used before its definition.
  await writeFile(path.join(suppressedDir, 'jsx.js'), 'import Comp from "./c.js"\nimport * as ns from "./n.js"\nconst a = 1\nconst b = 2\nexport const v = <div a={a}><Comp /><ns.Item />{b}</div>\nexport const w = <C2 />\nconst C2 = () => null\n');
  const scopeJsx = await exec(path.join(baseDir, 'node_modules/native/neostandard/scope.js'), ['--rules', 'no-unused-vars,no-use-before-define', 'jsx.js'], suppressedDir);
  // A member name TypeScript's parser misreads (UPSTREAM.md U22): both owners report the file as
  // unchecked rather than check the wrong tree (no-undef would report `f`).
  await writeFile(path.join(suppressedDir, 'misread.js'), 'const o = {}\nconsole.log(o.\nf in o)\n');
  await writeFile(path.join(suppressedDir, 'owned.js'), 'let kept = notDefined\nexport default kept\n');
  const scopeMisread = await exec(path.join(baseDir, 'node_modules/native/neostandard/scope.js'), ['misread.js', 'owned.js'], suppressedDir);
  const tscMisread = await exec(path.join(baseDir, 'node_modules/native/neostandard/tsc.js'), ['misread.js', 'owned.js'], suppressedDir);
  const misreadAdvice = " this file: TypeScript's parser misreads the member name after this dot, on the next line (UPSTREAM.md U22); put the name on the dot's line";
  await writeFile(path.join(suppressedDir, 'flow.js'), 'export function f () {\n  return 1\n  console.log(2)\n}\n');
  await writeFile(path.join(suppressedDir, 'loop.js'), 'export function f (n) {\n  while (n) break\n}\n');
  await writeFile(path.join(suppressedDir, 'imported.mjs'), "import * as fs from 'node:fs'\nfs.x = 1\n");
  await writeFile(path.join(suppressedDir, 'math.js'), 'const m = Math\nexport default m()\n');
  // After a BOM, which ESLint does not read: the columns of line 1 are ESLint's only if the owner
  // strips it too.
  await writeFile(path.join(suppressedDir, 'keys.js'), '\u{FEFF}export default { a: 1, a: 2, n: 9007199254740993 }\n');
  const scopeCandidateOff = await exec(path.join(baseDir, 'node_modules/native/neostandard/scope.js'), ['unused.js', 'flow.js', 'loop.js', 'imported.mjs', 'math.js', 'keys.js'], suppressedDir);
  const scopeSyntaxOn = await exec(path.join(baseDir, 'node_modules/native/neostandard/scope.js'), ['--rules', 'unicode-bom,no-dupe-keys,no-loss-of-precision', 'keys.js', 'math.js'], suppressedDir);
  const scopeObjOn = await exec(path.join(baseDir, 'node_modules/native/neostandard/scope.js'), ['--rules', 'no-obj-calls', 'math.js', 'loop.js'], suppressedDir);
  const scopeImportOn = await exec(path.join(baseDir, 'node_modules/native/neostandard/scope.js'), ['--rules', 'no-import-assign', 'imported.mjs', 'loop.js'], suppressedDir);
  const scopeLoopOn = await exec(path.join(baseDir, 'node_modules/native/neostandard/scope.js'), ['--rules', 'no-unmodified-loop-condition', 'loop.js', 'flow.js'], suppressedDir);
  const scopeFlowOn = await exec(path.join(baseDir, 'node_modules/native/neostandard/scope.js'), ['--rules', 'no-unreachable,no-fallthrough,array-callback-return', 'flow.js', 'unused.js'], suppressedDir);
  const scopeCandidateOn = await exec(path.join(baseDir, 'node_modules/native/neostandard/scope.js'), ['--rules', 'no-unused-vars', 'unused.js'], suppressedDir);
  await writeFile(path.join(suppressedDir, 'dupe.cjs'), 'function f (a, a) { return a }\nmodule.exports = f\n');
  const tscCandidateOff = await exec(path.join(baseDir, 'node_modules/native/neostandard/tsc.js'), ['dupe.cjs'], suppressedDir);
  const tscCandidateOn = await exec(path.join(baseDir, 'node_modules/native/neostandard/tsc.js'), ['--rules', 'no-dupe-args', 'dupe.cjs'], suppressedDir);
  await writeFile(path.join(suppressedDir, 'commented.js'), '/* global describe */\n/* global describe */\ndescribe()\n');
  const [tscCommentsOff, scopeCommentsOff] = await Promise.all(['tsc.js', 'scope.js'].map(owner => exec(path.join(baseDir, `node_modules/native/neostandard/${owner}`), ['commented.js'], suppressedDir)));
  const [tscCommentsOn, scopeCommentsOn] = await Promise.all(['tsc.js', 'scope.js'].map(owner => exec(path.join(baseDir, `node_modules/native/neostandard/${owner}`), ['--comment-globals', 'commented.js'], suppressedDir)));
  const tscSuppressed = await exec(path.join(baseDir, 'node_modules/native/neostandard/tsc.js'), ['ts-ignored.js'], suppressedDir);
  const scopeCheckerFiltered = await exec(path.join(baseDir, 'node_modules/native/neostandard/scope.js'), ['--rules', 'no-redeclare', 'scoped.js'], baseDir);
  const layerDir = await project(root, 'layer', 'version = 1\nroot = true\nextends = "./node_modules/native/voxpelli/.config-src"\n', LAYER_FILES);
  const tsEslint = await exec(BIN.eslint, ['--format', 'json', 'typed.ts'], layerDir);
  const tsRules = JSON.parse(tsEslint.out.slice(tsEslint.out.indexOf('[')))[0].messages.map((/** @type {{ ruleId: string }} */ message) => message.ruleId);
  const testAstGrep = await exec(BIN.astGrep, ['scan', '--json=stream', 'test/unused.test.js'], layerDir);
  const layerScoped = await exec(BIN.eslint, ['--format', 'json', 'scoped.js'], layerDir);
  const layerScopedRules = new Set(JSON.parse(layerScoped.out.slice(layerScoped.out.indexOf('[')))[0].messages.map((/** @type {{ ruleId: string }} */ message) => message.ruleId));
  const layer = await engines(layerDir);
  const nestedDir = await project(root, 'nested', 'version = 1\nroot = true\nextends = "./node_modules/native/voxpelli/.config-src"\n\n[sources]\n"eslint.config.js" = "./eslint.local.js"\n', {
    'eslint.local.js': "import config from './node_modules/native/voxpelli/eslint.config.js';\n\nexport default [...config, { rules: { 'id-denylist': ['error', 'q'] } }];\n",
  });
  const nested = await engines(nestedDir);
  const explain = await exec(CLI, ['explain', 'dprint.json', '--allow-read', NATIVE_DIR], nestedDir);
  const explainTsconfig = await exec(CLI, ['explain', 'tsconfig.json', '--allow-read', NATIVE_DIR], nestedDir);
  if (process.env['DEBUG']) process.stdout.write(`${explain.out}\n${explainTsconfig.out}\n`);
  const noStyleDir = await project(root, 'nostyle', 'version = 1\nroot = true\nextends = "./node_modules/native/voxpelli-nostyle/.config-src"\n', LAYER_FILES);
  const noStyleTs = await exec(BIN.eslint, ['--format', 'json', 'typed.ts'], noStyleDir);
  const noStyleTsRules = JSON.parse(noStyleTs.out.slice(noStyleTs.out.indexOf('[')))[0].messages.map((/** @type {{ ruleId: string }} */ message) => message.ruleId);
  const noStyleHasDprint = await readFile(path.join(noStyleDir, 'dprint.json'), 'utf8').then(() => true, () => false);
  const noStyle = await engines(noStyleDir);

  /** @type {Array<[string, boolean]>} */
  const checks = [
    ['base: ast-grep reports yoda and object-shorthand', base.astGrep.includes('yoda') && base.astGrep.includes('object-shorthand')],
    ['base: ESLint has turned yoda and object-shorthand off', !base.eslint.includes('yoda') && !base.eslint.includes('object-shorthand')],
    ['base: ESLint has turned no-const-assign off, and the scope owner reports it', !base.eslint.includes('no-const-assign') && scopeSample.code === 1 && /^sample\.js:\d+:1 {2}'n' is constant\. {2}no-const-assign$/m.test(scopeSample.out)],
    ['base: dprint removes semicolons', !base.dprint.includes('const a = 1;')],
    ['base: ESLint has turned curly off, and dprint braces the multi-line if', !base.eslint.includes('curly') && /if \(n > 3\) \{/.test(base.dprint)],
    ['base: ESLint has turned no-undef and no-this-before-super off', !undefEslintRules.has('no-undef') && !undefEslintRules.has('no-this-before-super')],
    ['checker: tsc.js lists every name diagnostic of the installed TypeScript', NAME_DIAGNOSTICS.every(code => NO_UNDEF_CODES.has(code))],
    ['base: the tsc owner reports the three undefined names only, with no declaration leaking from other.js, this before super() but not in a class extending null, and nothing from a .ts file', undefChecker.code === 1 && undefChecker.out.trim() === "derived.js:2:52  'this' is not allowed before 'super()'.  no-this-before-super\nundef.js:3:19  'missing' is not defined.  no-undef\nundef.js:3:28  'fromOtherFile' is not defined.  no-undef\nundef.js:3:43  'fromGlobalThis' is not defined.  no-undef"],
    ['base: ESLint has turned prefer-const, no-redeclare and no-use-before-define off', ['prefer-const', 'no-redeclare', 'no-use-before-define'].every(rule => !scopedEslintRules.has(rule))],
    ['base: the scope owner reports one finding of each of its rules, with ESLint\'s message and position, and nothing from a .ts file', scopeChecker.code === 1 && scopeChecker.out.trim() === "scoped.js:1:5  'never' is never reassigned. Use 'const' instead.  prefer-const\nscoped.js:3:5  'twice' is already defined.  no-redeclare\nscoped.js:4:22  'later' was used before it was defined.  no-use-before-define"],
    ['base: the scope owner reads JSX tags and attribute values as ESLint 10 does with JSX on', scopeJsx.code === 1 && scopeJsx.stdout.trim() === "jsx.js:6:19  'C2' was used before it was defined.  no-use-before-define"],
    ['base: the scope owner runs its flow candidates (no-unreachable, no-fallthrough, array-callback-return) only when --rules names them (ADR 0026)', scopeFlowOn.code === 1 && scopeFlowOn.stdout.trim() === 'flow.js:3:3  Unreachable code.  no-unreachable' && !scopeCandidateOff.stdout.includes('flow.js')],
    ['base: both owners report a file whose member name TypeScript misreads as unchecked, and check the rest (UPSTREAM.md U22)', scopeMisread.code === 2 && scopeMisread.stdout.trim() === "owned.js:1:5  'kept' is never reassigned. Use 'const' instead.  prefer-const" && scopeMisread.err.trim() === `misread.js:2:14: could not check${misreadAdvice}` && tscMisread.code === 2 && tscMisread.stdout.trim() === "owned.js:1:12  'notDefined' is not defined.  no-undef" && tscMisread.err.trim() === `misread.js:2:14: TypeScript could not check${misreadAdvice}`],
    ['base: both owners ignore global comments unless --comment-globals is given, and then read them as ESLint does (STATUS decision 10)', tscCommentsOff?.stdout.trim() === "commented.js:3:1  'describe' is not defined.  no-undef" && scopeCommentsOff?.code === 0 && tscCommentsOn?.code === 0 && scopeCommentsOn?.stdout.trim() === "commented.js:2:11  'describe' is already defined.  no-redeclare"],
    ['base: the scope owner runs its candidate no-obj-calls only when --rules names it, following an alias (ADR 0026)', scopeObjOn.code === 1 && scopeObjOn.stdout.trim() === "math.js:2:16  'm' is reference to 'Math', which is not a function.  no-obj-calls" && !scopeCandidateOff.stdout.includes('math.js')],
    ['base: the scope owner runs its candidate no-import-assign only when --rules names it, reporting at the write (ADR 0026)', scopeImportOn.code === 1 && scopeImportOn.stdout.trim() === "imported.mjs:2:1  The members of 'fs' are read-only.  no-import-assign" && !scopeCandidateOff.stdout.includes('imported.mjs')],
    ['base: the scope owner runs its syntax candidates (unicode-bom, no-dupe-keys, no-loss-of-precision and three more) only when --rules names them, at ESLint\'s columns after a BOM (ADR 0026, STATUS decision 13)', scopeSyntaxOn.code === 1 && scopeSyntaxOn.stdout.trim() === "keys.js:1:1  Unexpected Unicode BOM (Byte Order Mark).  unicode-bom\nkeys.js:1:24  Duplicate key 'a'.  no-dupe-keys\nkeys.js:1:33  This number literal will lose precision at runtime.  no-loss-of-precision" && !scopeCandidateOff.stdout.includes('keys.js')],
    ['base: the scope owner runs its candidate no-unmodified-loop-condition only when --rules names it (ADR 0026)', scopeLoopOn.code === 1 && scopeLoopOn.stdout.trim() === "loop.js:2:10  'n' is not modified in this loop.  no-unmodified-loop-condition" && !scopeCandidateOff.stdout.includes('loop.js')],
    ['base: the scope owner runs its candidate no-unused-vars only when --rules names it (ADR 0026)', scopeCandidateOff.code === 0 && scopeCandidateOff.stdout === '' && scopeCandidateOn.code === 1 && scopeCandidateOn.stdout.trim() === "unused.js:2:7  'dropped' is assigned a value but never used.  no-unused-vars"],
    ['base: the tsc owner runs its candidate no-dupe-args only when --rules names it (ADR 0026)', tscCandidateOff.code === 0 && tscCandidateOff.stdout === '' && tscCandidateOn.code === 1 && tscCandidateOn.stdout.trim() === "dupe.cjs:1:12  Duplicate param 'a'.  no-dupe-args"],
    ['base: the tsc owner honours `// @ts-ignore` as its disable (ADR 0022): the line after it is not reported, the line before is', tscSuppressed.code === 1 && tscSuppressed.stdout.trim() === "ts-ignored.js:1:22  'notDefined' is not defined.  no-undef"],
    ['base: the tsc owner names both deep files as unchecked, exits 2, and still checks the file between them', tscDeep.code === 2 && tscDeep.err.includes('deep-parse.js: TypeScript could not check') && tscDeep.err.includes('deep-check.js: TypeScript could not check') && tscDeep.stdout.trim() === "derived.js:2:52  'this' is not allowed before 'super()'.  no-this-before-super"],
    ['base: the scope owner names both deep files as unchecked, exits 2, and still checks the file between them', scopeDeep.code === 2 && scopeDeep.err.includes('deep-parse.js: could not check') && scopeDeep.err.includes('deep-check.js: could not check') && scopeDeep.stdout === scopeChecker.stdout],
    ['base: --rules limits the scope owner to the rules named', scopeCheckerFiltered.code === 1 && scopeCheckerFiltered.out.trim() === "scoped.js:3:5  'twice' is already defined.  no-redeclare"],
    ['layer: ESLint still reports prefer-const, which only neostandard-native gives to the scope owner', layerScopedRules.has('prefer-const')],
    ['base: ast-grep reports object-shorthand on the quoted and the plain key', base.astGrepAt.includes('object-shorthand:3') && base.astGrepAt.includes('object-shorthand:4')],
    ['layer: ast-grep reports yoda (inherited)', layer.astGrep.includes('yoda')],
    ['layer: object-shorthand, inherited from the no-style layer, reports the plain key only (avoidQuotes)', layer.astGrepAt.filter(at => at.startsWith('object-shorthand:')).join(',') === 'object-shorthand:4'],
    ['layer: the avoidQuotes method check reports the quoted method', layer.astGrepAt.includes('object-shorthand--literal-method:5')],
    ['layer: ESLint has turned object-shorthand off', !layer.eslint.includes('object-shorthand')],
    ['layer: ESLint does not report yoda or no-const-assign', !layer.eslint.includes('yoda') && !layer.eslint.includes('no-const-assign')],
    ['layer: tsc reports only the const assignment (TS2588)', JSON.stringify(layer.tsc) === '["TS2588"]'],
    ['layer: dprint keeps semicolons', layer.dprint.includes('const a = 1;')],
    ['layer: ast-grep reports the double quotes (inherited formatted port)', layer.astGrepAt.includes('stylistic__quotes:8')],
    ['layer: ESLint has turned @stylistic/quotes off in .js', !layer.eslint.includes('@stylistic/quotes')],
    ['layer: ESLint still reports yoda in .ts, which ast-grep does not read', tsRules.includes('yoda')],
    ['layer: ast-grep leaves no-unused-expressions to ESLint (set differently in tests)', !testAstGrep.out.includes('no-unused-expressions')],
    ['nested: the local eslint.config.js adds id-denylist', nested.eslint.includes('id-denylist') && !layer.eslint.includes('id-denylist')],
    ['nested: dprint, ast-grep and tsc behave as in layer', nested.dprint === layer.dprint && JSON.stringify(nested.astGrep) === JSON.stringify(layer.astGrep) && JSON.stringify(nested.tsc) === JSON.stringify(layer.tsc)],
    // neostandard-native is no longer in voxpelli-native's manifest chain: its dprint.json
    // reaches the project through dprint's own extends, not through ConfigSrc (ADR 0018).
    ['nested: explain traces dprint.json to voxpelli-native alone', explain.out.includes('voxpelli/dprint.json') && !explain.out.includes('neostandard')],
    ['nested: explain traces tsconfig.json through three manifests to voxpelli-nostyle-native', explainTsconfig.out.includes('"source": "node_modules/native/voxpelli-nostyle/tsconfig.json"') && explainTsconfig.out.includes('node_modules/native/voxpelli/.config-src')],
    ['nostyle: no dprint.json is materialized', !noStyleHasDprint],
    ['nostyle: ast-grep reports yoda (a base port, by path)', noStyle.astGrep.includes('yoda')],
    ['nostyle: neither engine reports the double quotes', !noStyle.astGrep.includes('stylistic__quotes') && !noStyle.eslint.includes('@stylistic/quotes')],
    ['nostyle: ESLint has turned yoda off in .js and still reports it in .ts', !noStyle.eslint.includes('yoda') && noStyleTsRules.includes('yoda')],
    ['nostyle: tsc reports the const assignment (TS2588)', noStyle.tsc.includes('TS2588')],
    ['nostyle: its own object-shorthand ports report the plain key and the quoted method', noStyle.astGrepAt.filter(at => at.startsWith('object-shorthand:')).join(',') === 'object-shorthand:4' && noStyle.astGrepAt.includes('object-shorthand--literal-method:5')],
    ['nostyle: ESLint has turned object-shorthand off', !noStyle.eslint.includes('object-shorthand')],
    ['nostyle: ESLint still reports curly, which no formatter enforces there', noStyle.eslint.includes('curly')],
    ['layer: ESLint has turned curly off, and dprint braces the multi-line if', !layer.eslint.includes('curly') && /if \(n > 3\) \{/.test(layer.dprint)],
  ];
  for (const [label, ok] of checks) process.stdout.write(`${ok ? 'ok  ' : 'FAIL'} ${label}\n`);
  if (process.env['DEBUG']) process.stdout.write(layer.tscOut);
  process.stdout.write(`\nbase   ${JSON.stringify(base, ['eslint', 'astGrep', 'tsc'])}\nlayer  ${JSON.stringify(layer, ['eslint', 'astGrep', 'tsc'])}\nnested ${JSON.stringify(nested, ['eslint', 'astGrep', 'tsc'])}\nnostyle ${JSON.stringify(noStyle, ['eslint', 'astGrep', 'tsc'])}\n`);
  if (checks.some(([, ok]) => !ok)) process.exitCode = 1;
} finally {
  await rm(root, { force: true, recursive: true });
}
