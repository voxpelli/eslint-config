// no-unused-vars with neostandard's options, for the filtered tsc spike: ESLint referees it.
/** @import { Shadowed } from './types.js' */
import used from 'used'
import unusedDefault from 'unused-default'
import { a1, b1 } from 'unused-list'
import * as unusedNamespace from 'unused-namespace'

export function shadowed () {
  const Shadowed = 1
  return Shadowed + used
}

// Placement: the last write in the variable's own function scope.
let lastWrite = 1
lastWrite = 2
function writesOutside () {
  lastWrite = 3
}
writesOutside()

// Destructuring.
const { usedKey, ...restUnused } = { usedKey: 1 }
const { siblingUnused, ...restUsed } = { siblingUnused: 1 }
const [_skipped, second] = [1, 2]
console.log(usedKey, restUsed, second)

// ESLint's exemptions that TypeScript has no counterpart for.
try {
  JSON.parse('{')
} catch ({ _message }) {}
export const { _exported } = { _exported: 1 }
export function firstKey (obj) {
  for (const key in obj) return key
}
export function anyKey (obj) {
  let name
  for (name in obj) {
    return true
  }
  return false
}

// Self-updates and self-calls: ESLint does not count them as uses, TypeScript does.
let counter = 0
counter++
const recurse = () => recurse()
