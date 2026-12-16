// no-undef edge cases for neostandard-native's filtered checker (ADR 0022). One per line.
/** @type {NotAValue} */
export const a = typeof (parenthesized) === 'undefined'
export const b = typeof directGone === 'undefined'
self.expando = 1
export class Member {
  count = 1
  read () { return count }
}
export const c = { shorthandMissing }
export const d = hasOwnProperty.call({}, 'x') && isPrototypeOf
export async function e () { await later(); return undeclaredInAsync }
globalThis.leaked = 1
export const f = leaked
globalThis['leakedByKey'] = 1
export const g = { leakedByKey }
this.leakedByThis = 1
export const h = leakedByThis
Object.defineProperty(globalThis, 'leakedByDefine', { value: 1 })
export const i = leakedByDefine
Holder.prop = 1
export const { prop: aliased } = Holder
