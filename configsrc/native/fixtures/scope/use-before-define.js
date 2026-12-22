// no-use-before-define (functions, classes and variables all false). One construct per line.
import { later } from 'node:path'
export const r1 = later
export function f1 () { x1 = 1; var x1; return x1 }
export function f2 () { return () => y2 } const y2 = 1
export function f3 () { z3(); function z3 () {} }
export const r4 = (() => w4)(); const w4 = 1
export const r5 = (function () { return v5 })(); const v5 = 1
export const r6 = (async () => u6)(); const u6 = 1
export function f7 (a = b7, b7 = 1) { return a + b7 }
export function f8 (a = c8) { const c8 = 1; return a + c8 }
export const { d9 = d9 } = {}
export function f10 () { for (const e10 of e10) {} }
export class C11 extends Object { static s = C11.name; m () { return C11 } }
export class C12 { static { C12.done = true } }
export function f13 () { try {} catch (err) { return err } }
export function f14 () { g14 = 1; let g14; return g14 }
export function f15 () { { h15 = 1 } let h15; return h15 }
export const k16 = k16b; const k16b = 1
export function f17 () { const m17 = m17 + 1; return m17 }
// `arguments` is not a declared variable: never used before its definition.
export function ua () { const n = arguments.length; return n }
// allowNamedExports: false: a named export before the declaration.
export { ne1, ne2 as ne2b, ne3 }
const ne1 = 1
function ne2 () {}
class ne3 {}
