// Edge-case fixtures, batch A. One construct per line.
/* eslint-disable */
let a = 1; let b = 2; let c; let x = 1; const o = { m () {} }; const f = () => {}; const args = []; const y = 3
export const s1 = [1,,2]
export const s2 = [,]
export const s3 = [1,]
export const s4 = [,,]
export const s5 = [1,,]
export const s6 = ["x,,y"]
export const s7 = [, 1]
export const s8 = [[1,,2], 3]
export const s9 = [1, 2, 3]
export const s10 = [1, [2], 3]
export const d1 = { x: 1, x: 2 }
export const d2 = { x: 1, y: 2 }
export const d3 = { 'x': 1, x: 2 }
export const d4 = { x: 1, [a]: 2, x: 3 }
export const d5 = { 1: 1, 1: 2 }
export const d6 = { x: 1, x() {} }
export const d7 = { get x () { return 1 }, set x (v) {} }
export const d8 = { get x () { return 1 }, get x () { return 2 } }
export const d9 = { set x (v) {}, x: 1 }
export const d10 = { x, x }
export const d11 = { get x () { return 1 }, x: 1 }
export const d12 = { x: { y: 1 }, y: 2 }
export const d13 = { x: 1, x () {}, get x () { return 1 } }
export const bo1 = !!a
export const bo2 = Boolean(a)
export function bo3 () { if (!!a) return 1 }
export function bo4 () { if (Boolean(a)) return 1 }
export function bo5 () { while (!!a) break }
export function bo6 () { do {} while (Boolean(a)) }
export function bo7 () { for (;!!a;) break }
export function bo8 () { return a ? !!b : c }
export function bo9 () { return !Boolean(a) }
export function bo10 () { return !!a }
export function bo11 () { return Boolean(!!a) }
export function bo12 () { return new Boolean(!!a) }
export function bo13 () { return Boolean(Boolean(a)) }
export function bo14 () { if (!!!a) return 1 }
export function bo15 () { if ((!!a)) return 1 }
export function bo16 () { if (!!a && b) return 1 }
export function bo17 () { if ((Boolean(a))) return 1 }
export function bo18 () { return Boolean() }
export function bo19 () { if (!Boolean()) return 1 }
export function bo20 () { return !(!a) }
export function bo21 () { if (!(!a)) return 1 }
export function lb1 () { { let p = 1 } }
export function lb2 () { { x() } }
export function lb3 () { { { let p = 1 } } }
export function lb4 () { { let p = 1 } ; y() }
export function lb5 () { switch (a) { case 1: { let p = 1 } } }
export function lb6 () { switch (a) { case 1: { x() } } }
export function lb7 () { switch (a) { case 1: x(); { y() } } }
export function lb8 () { { var v = 1 } }
export function lb9 () { { class C {} } }
export function lb10 () { { function t () {} } }
export function lb11 () { x(); { function t () {} } }
export function lb12 () { { const k = 1 } }
{ let top = 1 }
{ x() }
export function cd1 () { switch (a) { case 1: let q1 = 1; break } }
export function cd2 () { switch (a) { case 1: const q2 = 1; break } }
export function cd3 () { switch (a) { case 1: var q3 = 1; break } }
export function cd4 () { switch (a) { default: class Q4 {} } }
export function cd5 () { switch (a) { case 1: function q5 () {} } }
export function cd6 () { switch (a) { case 1: { let q6 = 1 } } }
export function cd7 () { switch (a) { case 1: y(); let q7 = 1 } }
export function cd8 () { switch (a) { case 1: let q8 = 1; case 2: let q9 = 2 } }
export const ap1 = new Promise(async (r) => { r(1) })
export const ap2 = new Promise(async function (r) { r(1) })
export const ap3 = new Promise((r) => { r(1) })
export const ap4 = new Promise(x, async () => {})
export const ap5 = new Foo(async () => {})
export const ap6 = new Promise(async () => {}).then(f)
export const uc1 = o.m.call(o, 1)
export const uc2 = o.m.apply(o, [1])
export const uc3 = o.m.call(c, 1)
export const uc4 = f.call(null, 1)
export const uc5 = f.call(undefined)
export const uc6 = f.call(this, 1)
export const uc7 = o.m.call(null, 1)
export const uc8 = f.apply(null, [1, 2])
export const uc9 = f.apply(null, args)
export const uc10 = f.call()
export const uc11 = this.x.call(this, 1)
export const eb1 = (() => 1).bind(o)
export const eb2 = (function () { return 1 }).bind(o)
export const eb3 = (function () { return this }).bind(o)
export const eb4 = (() => this).bind(o)
export const eb5 = (() => 1).bind(...args)
export const eb6 = (() => 1).bind(o, 1)
export const eb7 = f.bind(o)
export const eb8 = (function () { return function () { return this } }).bind(o)
