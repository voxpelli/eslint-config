// The regex experiment's own fixture: no-invalid-regexp on RegExp calls.

export const unterminated = RegExp('[')
export const created = new RegExp('a(')
export const flags = new RegExp('a', 'z')
export const duplicate = RegExp('a', 'gg')
export const both = RegExp('a', 'uv')
export const unicodeOnly = RegExp('\\u{110000}', 'u')
export const unknownFlags = RegExp('\\p{Foo}', someFlags())
export const parens = (RegExp)(('['))
export const template = RegExp(`[`)
export const fine = new RegExp('[a]', 'g')
export const emptyFlags = RegExp('[', '')
function someFlags () { return 'u' }
export function shadowed (RegExp) {
  return RegExp('[')
}
export const member = globalThis.RegExp('[')
