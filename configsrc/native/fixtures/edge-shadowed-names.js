// Globals that ports check by name, shadowed by local bindings. ESLint resolves each name
// through scope analysis and reports only the global. Every case also has an unshadowed twin.

// no-array-constructor
export function arrayParam (Array) {
  return new Array(1, 2) // shadowed: not reported by ESLint
}
export const arrayGlobal = new Array(1, 2)
export function arrayLet () {
  const Array = class {}
  return Array(1, 2)
}

// no-new-native-nonconstructor
export function symbolParam (Symbol) {
  return new Symbol('a')
}
export function bigintLocal () {
  class BigInt {}
  return new BigInt()
}
export const symbolGlobal = () => new Symbol('b')

// prefer-regex-literals
export function regexpParam (RegExp) {
  return new RegExp('abc')
}
export function regexpCatch () {
  try { return 1 } catch (RegExp) { return RegExp('abc') }
}
export const regexpGlobal = new RegExp('abc')

// no-async-promise-executor
export function promiseParam (Promise) {
  return new Promise(async (resolve) => { resolve() })
}
export const promiseGlobal = new Promise(async (resolve) => { resolve() })

// no-extend-native
export function extendParam (Object) {
  Object.prototype.foo = 1
}
export function extendLocal () {
  const Map = function () {}
  Map.prototype.bar = 2
  Object.defineProperty(Map.prototype, 'baz', { value: 3 })
}
Array.prototype.qux = 4

// no-useless-call
export function uselessUndefined (fn, undefined) {
  return fn.call(undefined, 1)
}
export const uselessGlobal = (fn) => fn.call(undefined, 1)
