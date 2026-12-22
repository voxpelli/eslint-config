// The regex experiment's own fixture: no-useless-backreference on literals and RegExp calls.

export const nested = /(a\1)/
export const forward = /\1(a)/
export const backward = /(?<=(a)\1)b/
export const lookbehindForward = /(?<=\1(a))b/
export const disjunctive = /(a)|\1b/
export const negative = /(?!(a))\1b/
export const named = /\k<foo>(?<foo>bar)/
export const fine = /(a)\1/
export const call = new RegExp('\\1(a)')
export const callFlags = RegExp('(a)|\\1', 'u')
const pattern = '(a\\1)'
export const alias = RegExp(pattern)
export const literalArgument = RegExp(/\1(a)/)
export const tracked = new globalThis.RegExp(`(?!(a))\\1`)
const regexAlias = /\1(a)/
export const viaAlias = RegExp(regexAlias)
const mutated = /\1(b)/
mutated.lastIndex = 1
export const viaMutated = RegExp(mutated)
let once = '\\1(a)'
export const viaLet = RegExp(once)
export const viaFlags = RegExp('(a)|\\1', regexAlias)
export const viaPlus = RegExp('\\1' + '(a)')
export const viaRegexPlus = RegExp(regexAlias + '')
