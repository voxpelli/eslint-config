// The regex experiment's own fixture: no-misleading-character-class on regex literals.

export const surrogateNoU = /^[👍]$/
export const surrogateEscaped = /^[\u{1F44D}]$/u
export const surrogateMixed = /[\uD83D\u{DC4D}]/u
export const combining = /^[Á]$/u
export const combiningEscaped = /^[A\u0301]$/u
export const modifier = /^[👶🏻]$/u
export const flags = /^[🇯🇵]$/u
export const joined = /^[👨‍👩‍👦]$/u
export const twoJoined = /^[👨‍👩‍👦👩‍👦]$/u
export const range = /[🇯-🇵]/u
export const fine = /^[👍]$/u
export const invalid = /[\u{110000}]/
export const twoClasses = /[👍][é]/
export const strings = ['/[👍]/', `[👍]`]

// Calls, through eslint-utils' ReferenceTracker: positions in string and template literals.
export const call = new RegExp('[👍]')
export const callU = RegExp('[\uD83D\uDC4D]', 'u')
export const callEscaped = RegExp("x[\\u{1F44D}]", `u`)
export const callTemplate = RegExp(`
  [👍]`)
const pattern = '[🇯🇵]'
export const callAlias = new RegExp(pattern, 'u')
export const callParens = new globalThis.RegExp(('[👍]'))
export const callRegex = RegExp(/[👍]/, 'u')
export const callRegexOnly = RegExp(/[👍]/)
const R = RegExp
export const callTracked = new R('[👶🏻]', 'u')
export const callUnknownFlags = RegExp("[👍]", someFlags())
function someFlags () { return "u" }
