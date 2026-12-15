// Scope fixtures for tsc-coverage.js. One construct per line.
/* eslint-disable */
import { basename } from 'node:path'
import * as ns from 'node:path'
export const k1 = 1
const k2 = 1; k2 = 2
export function f1 () {} f1 = 1
export class C1 {} C1 = 1
basename = 1
ns.join = 1
export class D1 { m () {} m () {} }
export class D2 { static s () {} s () {} }
export const o1 = { a: 1, a: 2 }
export const o2 = { a: 1, b: 2 }
var r1 = 1; var r1 = 2
export function u1 () { return 1; console.log(1) }
export function u2 () { throw new Error('x'); k1 }
export class S1 extends Map { constructor () { this.a = 1; super() } }
export class S2 extends Map { constructor () {} }
export class S3 extends Map { constructor () { super() } }
export class S4 { constructor () { super.x() } }
export const m1 = Math()
export const m2 = JSON()
export const m3 = Reflect()
export const m4 = new Math()
notDefinedAnywhere()
export const g1 = typeof notDefinedEither
let unused1 = 1
export function unusedParam (p) { return 1 }
export function usedBefore () { use(y1); let y1 = 1 }
export function use (v) { return v }
export function hoisted () { return h(); function h () { return 1 } }
export const { a: rest1, ...rest2 } = o1
try { use(1) } catch (err) {}
export function fe () { const fx = 1; return fx }
