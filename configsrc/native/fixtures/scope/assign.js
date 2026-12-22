// no-const-assign, no-class-assign, no-func-assign. One construct per line.
import imported, { named } from 'node:fs'
export function c1 () { const a = 1; a = 2; return a }
export function c2 () { const a = 1; a += 1; a++; return a }
export function c3 () { const [a] = [1]; [a] = [2]; ({ b: a } = {}); return a }
export function c4 () { for (const k in {}) { k = 1 } }
export function c5 () { const o = {}; o.x = 1; return o }
export function c6 () { const a = 1; ({ a = 2 } = {}); return a }
export function c7 () { const a = 1; function inner () { a = 2 } return inner }
export class K1 {} K1 = 1
export function k2 () { class K2 { m () { K2 = 1 } } return K2 }
export const K3 = class K3b { m () { K3b = 1 } }
export function k4 () { class K4 {} ({ K4 } = {}); return K4 }
export function f1 () {} f1 = 1
export function f2 () { function g () {} g++; [g] = [1]; return g }
export const f3 = function f3b () { f3b = 1 }
export function f4 () { var h = 1; function h () {} h = 2; return h }
export function f5 (p) { p = 1; return p }
export function f6 () { let l = 1; l = 2; return l }
export function f7 () { const t = 1; delete t.x; return t }
export function i1 () { imported = 1; named++ }
export function t1 () { try {} catch (caught) { caught = 1; return caught } }
export function t2 () { try {} catch ({ message }) { message = 1; return message } }
export function x1 () { const g = function g2 () {}; g2 = 1; return g }
