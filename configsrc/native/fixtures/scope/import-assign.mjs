// The scope owner's no-import-assign (ADR 0026: a candidate): every form of ESLint's rule, and
// where it reports.
import def, { named } from 'node:path'
import * as ns from 'node:fs'
import * as other from 'node:os'

export function writes (value) {
  def = value
  named++
  ;[named] = [value]
  ;({ named } = value)
  ;[named = 1] = []
  for (named of value) console.log(named)
  named += 1
}

export function members (value, key) {
  ns.x = value
  ns[key] = value
  ;(ns).y = value
  ns.x++
  --ns.y
  delete ns.z
  ;[ns.a] = value
  ;({ b: ns.b } = value)
  ;[...ns.c] = value
  ;({ ...ns.d } = value)
  ;[ns.e = 1] = value
  for (ns.f in value) console.log(ns)
  for (ns.g of value) console.log(ns)
  Object.assign(ns, value)
  Object['freeze'](ns)
  Reflect.set(ns, key, value)
  Object.keys(ns)
  f([ns.h])
  ns.i?.j
  other.k += 1
}

function f () {}

export function shadowed (Object, value) {
  Object.assign(ns, value)
  {
    const Reflect = value
    Reflect.set(ns, 'a', 1)
  }
}
