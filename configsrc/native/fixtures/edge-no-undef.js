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
