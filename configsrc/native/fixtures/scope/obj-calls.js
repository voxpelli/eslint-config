// The scope owner's no-obj-calls (ADR 0026: a candidate): ESLint's rule and the references its
// ReferenceTracker follows.

export function direct () {
  Math()
  new JSON()
  Reflect?.()
  ;(Atomics)()
  globalThis()
  return Intl.Collator()
}

export function throughGlobals () {
  globalThis.Math()
  window['JSON']()
  global.Reflect()
  new globalThis.Intl()
  globalThis.Math.max(1)
}

export function aliases (flag) {
  const m = Math
  m()
  const { JSON: j, Reflect: r = 1, ...rest } = globalThis
  j()
  r()
  rest()
  let a
  a = flag ? Math : JSON
  a()
  const b = (flag, Atomics)
  b()
  const c = (Atomics, flag)
  c()
  const d = flag || Math
  new d()
  ;(flag ?? JSON)()
  ;({ Math: a } = globalThis)
  a()
}

export function params (x = Math, { Intl: i } = globalThis) {
  x()
  i()
}

export function shadowed () {
  const Math = () => 1
  return Math()
}
