// Edge-case fixtures, batch C. One construct per line.
/* eslint-disable */
const o = {}; const p = {}; const f = () => {}; const g = () => {}; const cb = () => {}; const callback = () => {}; const cc = {}; const x = 1;
export function a1 () { Array.prototype.foo = 1 }
export function a2 () { Object.prototype.bar += 2 }
export function a3 () { Object.defineProperty(Array.prototype, 'x', {}) }
export function a4 () { Object.defineProperties(String.prototype, {}) }
export function a5 () { Array.prototype.foo.bar = 1 }
export function a6 () { Array.prototype.baz }
export function a7 () { Array.prototype = {} }
export function a8 () { myArray.prototype.x = 1 }
export function a9 () { Object.defineProperty(o, 'x', Array.prototype) }
export function b1 () { const o2 = { get a () { return 1 }, set a (v) {} } }
export function b2 () { const o3 = { set b (v) {} } }
export function b3 () { const o4 = { get c () { return 1 } } }
export function b4 () { const o5 = { set d (v) {}, get e () { return 1 } } }
export function b5 () { class K { get q () { return 1 } set q (v) {} } }
export function b6 () { class K { set r (v) {} } }
export function b7 () { class K { static set s (v) {} } }
export function b8 () { class K { static get t () { return 1 } set t (v) {} } }
export function b9 () { class K { get u () { return 1 } static set u (v) {} } }
export function c1 () { Object.defineProperty(o, 'x', { set: f }) }
export function c2 () { Object.defineProperty(o, 'x', { set: f, get: g }) }
export function c3 () { Reflect.defineProperty(o, 'x', { set: f }) }
export function c4 () { Object.defineProperty(o, 'x', { get: g }) }
export function c5 () { Object.create(p, { x: { set: f } }) }
export function c6 () { Object.create(p, { x: { set: f, get: g } }) }
export function c7 () { const d = { set: f } }
export function c8 () { Object.defineProperty(o, 'x', { set (v) {} }) }
export function c9 () { Object.defineProperty(o, 'x', { set }) }
export function d1 () { Object.defineProperties(o, { x: { set: f } }) }
export function d2 () { Object.defineProperty(o, 'x', { set: f, get: g }) }
export function d3 () { Object.create(p, p) }
export function d4 () { Object.assign(o, { set: f }) }
export function d5 () { const i = { get [x] () { return 1 } } }
export function d6 () { cb(1) }
export function e1 () { return import.meta.dirname + '/z' }
export function e2 () { return import.meta.filename + `/y` }
export function e3 () { return import.meta.dirname + 'z' }
export function e4 () { return import.meta.url + '/z' }
export function e5 () { return __dirname + '/x' }
export function e6 () { return __filename + 'a' }
export function e7 () { return x + __dirname + '/' }
export function e8 () { return `${__dirname}/w` }
export function e9 () { return `${__dirname}x` }
export function f1 () { return __dirname + path.sep + 'q' }
export function f2 () { return __dirname + f }
export function f3 () { return __dirname }
export function f4 () { return __dirname + '/' + f }
export function g1 () { cb('x') }
export function g2 () { cb(1) }
export function g3 () { cb(true) }
export function g4 () { cb(/re/) }
export function g5 () { cb(`t`) }
export function g6 () { cb([1]) }
export function g7 () { cb({}) }
export function g8 () { cb(null) }
export function g9 () { cb(undefined) }
export function h1 () { cb(f()) }
export function h2 () { cb(new Error('x')) }
export function h3 () { cb(!x) }
export function h4 () { cb('a' + 'b') }
export function h5 () { cb(('x')) }
export function h6 () { cb(x = 'y') }
export function h7 () { cb(x || 'y') }
export function h8 () { cb(x ? 'a' : 'b') }
export function h9 () { callback('x') }
export function i1 () { callback(null, 1) }
export function i2 () { foo('x') }
export function i3 () { callback(a, 'x') }
export function i4 () { cb?.('x') }
export function i5 () { cb(a.b) }
export function i6 () { cb('x' || 'y') }
export function i7 () { cb(a && 'x') }
export function j1 (err) {}
export function j2 (err) { return err }
export function j3 (error) {}
export function j4 (x, err) {}
export const j5 = function (err) {}
export const j6 = (err) => {}
export const j7 = err => 1
export const j8 = (err) => err
export const j9 = { m (err) {} }
export const k1 = { m (err) { console.log(err) } }
export class K1 { m (err) {} }
export function * k2 (err) {}
export function k3 (err) { return { err } }
export function k4 (err) { return obj.err }
export function k5 (err = 1) {}
export function k6 ({ err }) {}
export function k7 (err) { function inner () { return err } }
export function k8 (err) { err = 1 }
export function k9 (error) { return error }
export const l1 = (error) => 1
export function l2 ({ error }) {}
export function l3 (err, error) {}
export const m1 = new Promise((resolve, reject) => {})
export const m2 = new Promise((res, rej) => {})
export const m3 = new Promise(function (ok, fail) {})
export const m4 = new Promise(function (_resolve, _reject) {})
export const m5 = new Promise(resolve => 1)
export const m6 = new Promise(r => 1)
export const m7 = new Promise(({ a }, b) => 1)
export const m8 = new Promise((resolve = 1, reject) => 1)
export const m9 = new Promise((resolve, x) => 1)
export const n1 = new Foo((a, b) => 1)
export const n2 = new Promise((resolve, reject, extra) => 1)
export const n3 = new Promise((res, rej) => 1, 2)
export const n4 = new Promise(res => 1, 2)
export const n5 = new Promise((_resolve, _reject) => 1)
