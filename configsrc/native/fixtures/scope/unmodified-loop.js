// The scope owner's no-unmodified-loop-condition (ADR 0026: a candidate): ESLint's rule, its
// groups, its modifiers in called function declarations, and configured globals.

export function plain (items) {
  let index = 0
  while (index < items.length) console.log(items[index])
  let done = false
  while (!done) {
    done = items.pop() === undefined
  }
}

export function grouped (limit) {
  let count = 0
  let other = 0
  while (count < other) {
    count++
  }
  while (limit > other) {
    console.log(limit)
  }
  while (limit ? other : count) {
    console.log(limit)
  }
}

let shared = 0
function step () {
  shared += 1
}
export function viaCall () {
  while (shared < 10) step()
  const later = () => { shared = 0 }
  while (shared) later()
}

export function forms (n) {
  for (let i = 0; n; i++) console.log(i)
  do {
    console.log(n)
  } while (n)
  for (var j = 0; j < n;) { var k = j; j = k + 1 }
  while (process) break
  while (undefined) break
  while (n < ((x) => x)(1)) break
  while (n in { [n]: 1 }) break
}

export async function waits (n) {
  while (n > await Promise.resolve(1)) break
  while (n > import(n)) break
  while (n < `${n}`) break
}

export function implicitArguments () {
  while (arguments) break
  const inner = () => {
    while (arguments) break
  }
  return inner
}

export function shadowedArguments (...rest) {
  let arguments_ = rest
  while (arguments_) arguments_ = undefined
}
