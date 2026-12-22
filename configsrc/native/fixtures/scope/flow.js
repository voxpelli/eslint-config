// The scope owner's flow rules (ADR 0026: candidates): no-unreachable, no-fallthrough and
// array-callback-return, with each of ESLint's messages.

export function early (value) {
  return value
  // eslint-disable-next-line no-unreachable -- inline config is off in the evidence
  console.log('never')
}

export function cases (value) {
  switch (value) {
    case 1:
      console.log('one')
    case 2:
      console.log('two')
      // falls through
    case 3:
      console.log('three')
    default:
      console.log('other')
  }
}

export const doubled = [1, 2].map(function double (n) {
  if (n > 1) return n * 2
})

export const found = [1, 2].filter((n) => {
  console.log(n)
})

export const listed = Array.fromAsync([1], async (n) => {
  if (n) return
  return n
})

export const sorted = [2, 1].sort(function () {
  return
})

export const fine = [1, 2].map((n) => n * 2)
