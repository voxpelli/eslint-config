// Small programs where ESLint's code paths and TypeScript's differ, each checked against ESLint:
// what reach.mjs encodes, one case at a time. Exits 1 on any difference.
//
//   node native/experiments/flow/cases.mjs

import { Linter } from 'eslint';
import ts from 'typescript';

import { analyze } from './reach.mjs';

const l = new Linter();
const cfg = { languageOptions: { ecmaVersion: 'latest', sourceType: 'module' }, rules: { 'no-unreachable': 'error', 'no-fallthrough': 'error' } };
const cases = [
  'switch (foo) { case 0: try { break; } finally {} default: b(); }',
  'for (;;) { try { break } finally {} }\nafter()',
  'function f () { try { return 1 } catch (e) { e() } }',
  'function f () { try { let x = 1 } catch (e) { g() } }',
  'function f () { try { return } finally { } \n x() }',
  'while (x) { try { continue } finally {} \n y() }',
  'function f () { try { throw 1 } finally { } \n x() }',
  'while (false) { a() }\nb()', 'do { a() } while (true)\nb()', 'do { continue } while (x)\nb()',
  'for (;;) { a() }\nb()', 'function f(){ switch (x) { case 1: return; default: return }\nb() }',
  'l: { break l; a() }\nb()', 'function* g(){ try { yield 1 } catch (e) { c() } }',
  'function f(){ try { throw 1 } catch (e) { return } finally { c() } \n d() }',
  'class A extends B { x = 1; constructor () { } }',
  'function f(){ return; var a; b() }', 'function f(){ return; a(); function g(){ h() } b() }',
  'while (true) { if (true) break; var x = 1; }',
  'function* foo() {\n try {\n return;\n } catch (err) {\n return err;\n }\n}',
  'switch (foo) { case 0: a();\n// falls through\n case 1: b(); case 2: c() }',
  'switch(foo) { case 0: // c\n\n case 1: break; }',
  'switch (foo) { case 0: { a(); /* falls through */ } case 1: }',
  'function f(){ return\n let x = 1\n x++ }',
];
let bad = 0;
for (const src of cases) {
  const want = l.verify(src, cfg).filter(m => m.ruleId).map(m => `${m.ruleId}@${m.line}:${m.column}`).sort().join(' ');
  const sf = ts.createSourceFile('x.js', src, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const r = analyze(sf); const at = (rule, p) => { const { character, line } = sf.getLineAndCharacterOfPosition(p); return `${rule}@${line + 1}:${character + 1}`; };
  const got = [...r.unreachable.map(p => at('no-unreachable', p)), ...r.fallthrough.map(p => at('no-fallthrough', p))].sort().join(' ');
  if (want === got) {
    continue;
  }

  bad++; console.log('DIFF', JSON.stringify(src), '\n  eslint:', want, '\n  ours:  ', got);
}
console.log(cases.length, 'cases,', bad, 'differ');
if (bad) process.exitCode = 1;
