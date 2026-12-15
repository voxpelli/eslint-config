// Edge-case fixtures, batch 2 (expression and statement rules). One construct per line.
/* eslint-disable */
let a = 1; let b = 2; let c; const o = {}; const f = () => {}; const e = new Error('x')
if ('red' === a) c = 1
if (a === 'red') c = 1
if (-1 < a) c = 1
if (1 < 2) c = 1
if (`x` == a) c = 1
if (`x${a}` == a) c = 1
if (null == a) c = 1
export function t1 () { throw 'error' }
export function t2 () { throw 1 + 2 }
export function t3 () { throw e }
export function t4 () { throw new Error('x') }
export function t5 () { throw a || e }
export function t6 () { throw `x` }
export function t7 () { throw undefined }
let u1 = undefined
var u2 = undefined
const u3 = undefined
let u4
let { u5 } = undefined
c = new foo()
c = new Foo()
c = new o.bar()
c = new o.Bar()
c = Foo()
if (c = a) b = 1
if ((c = a)) b = 1
while (c = a) break
while ((c = a)) break
for (; c = a;) break
do { break } while (c = a)
c = (c = a) ? 1 : 2
export function r1 () { return c = a }
export function r2 () { return (c = a) }
export const r3 = () => c = a
export const r4 = () => (c = a)
export const r5 = () => { c = a }
c = { ['k']: 1 }
c = { [a]: 1 }
c = { ['__proto__']: 1 }
c = { ['m'] () {} }
export class K1 { ['m'] () {} }
export class K2 { ['constructor'] () {} }
export class K3 { ['x'] = 1 }
export class K4 { static ['prototype'] = 1 }
c = { a: a }
c = { a: b }
c = { a }
c = { 'a': a }
export function y1 () { try { f() } catch (err) { throw err } }
export function y2 () { try { f() } catch (err) { console.log(err); throw err } }
export function y3 () { try { f() } catch (err) { throw err } finally { f() } }
export function y4 () { try { f() } catch (err) { throw e } }
c = eval('1')
c = globalThis.eval('1')
c = (0, eval)('1')
c = o.eval('1')
setTimeout('f()', 1)
setTimeout(f, 1)
setInterval('f' + 'x', 1)
globalThis.setTimeout('f()', 1)
setTimeout(`f()`, 1)
c = typeof a === 'strnig'
c = typeof a === 'string'
c = typeof a === b
c = typeof a === typeof b
c = 'undefimed' == typeof a
c = typeof a == undefined
if (a) {}
if (a) { /* empty */ }
try { f() } catch {}
switch (a) {}
export function emptyFn () {}
while (a) {}
c = (a, b)
a, b
for (a = 1, b = 2; a < b; a++, b--) c = 1
c = ((a, b))
let v1 = 1, v2 = 2
let v3, v4
let v5 = 1, v6
for (let i = 0, j = 1; i < j; i++) c = 1
var v7 = 1, v8 = 2
export class C1 { constructor () {} }
export class C2 extends Map { constructor (...args) { super(...args) } }
export class C3 extends Map { constructor () { super() } }
export class C4 extends Map { constructor (x) { super(x) } }
export class C5 extends Map { constructor (...args) { super(...args); f() } }
export class C6 { constructor () { f() } }
c = /a  b/
c = /a {2}b/
c = /a [  ]b/
c = /a b/
c = /a  +b/
c = new RegExp('abc')
c = RegExp('abc', 'g')
c = new RegExp(a)
c = new RegExp(`x${a}`)
c = new RegExp(/abc/)
c = new RegExp('abc', a)
export class C7 extends Map { constructor (x, y) { super(y, x) } }
export class C8 extends Map { constructor (x = 1) { super(x) } }
export class C9 extends Map { constructor (x, y) { super(...arguments) } }
export class C10 extends Map { constructor (x, y) { super(x, y) } }
export class C11 extends Map { constructor () {} }
c = { 'b': b, "c": a }
do { break } while ((c = a))
c = ((c = a)) ? 1 : 2
export const sq1 = () => (a, b)
export const sq2 = () => ((a, b))
if (a, b) c = 1
if ((a, b)) c = 1
switch (a, b) {}
c = [a,
  (a, b)]
c = a +
  (b,
  a)
export function ra1 () { return c = a, c }
export function ra2 () { return a && (c = a) }
export function ra3 () { return c += 1 }
export const ra4 = () => a ? c = 1 : 2
c = new o.constructor()
c = new o['foo']()
c = new o.toString()
c = { undefined: undefined }
const { ['k']: kk } = o
let u6 = (undefined)
let u7 = /** @type {number|undefined} */ (undefined)
let w1, w2 = 1
c = new constructor()
export function ra5 () { return f(c = a) }
export function ra6 () { return f(c = a, b) }
export function ra7 () { return new Map(c = a) }
