// The scope owner's syntax candidates (scope/syntax.js): six rules that read syntax or text only.

export const keys = { a: 1, 'a': 2, 1: 3, '1': 4, 0x1: 5, [`a`]: 6, ['b']: 7, b: 8, __proto__: 1, ['__proto__']: 2, [null]: 1, null: 2 }
export const accessors = { get x () { return 1 }, set x (v) {}, x: 1, y () {}, get y () { return 2 }, 1n: 1, [1n]: 2, 1e3: 1, 1000: 2 }
export const nested = { a: { a: 1 }, a: 2, ...{ a: 3 }, [(`c`)]: 1, c: 2, 0o10: 1, 8: 2 }
export class Members {
  a () {}
  a () {}
  static a () {}
  get b () { return 1 }
  set b (v) {}
  b = 1
  #c = 1;
  ['d'] () {}
  d = 2
  static e = 1
  static get e () { return 1 }
}
export const numbers = [9007199254740993, 0.1, 1.000000000000000000001, 0x20000000000001, 0b11111111111111111111111111111111111111111111111111111, 1_000_000_000_000_000_001, 0, 0.0, 0.00, 12300000000000000000000, 1.2300000000000001e22, 0o777777777777777777777]
export const call = String
(1)
export const member = [1]
[0]
const tag = (s) => s
export const tagged = tag
`x`
const a = 1, foo = 2, g = 3
export const division = a
/foo/g
export const parens = (a
)
(1)
export const fine = String(
  1)
export const flagsKeyword = a
/foo/is

await // A top-level await is the operator, in every kind ESLint reads, so no call follows it.
(async () => {})()
