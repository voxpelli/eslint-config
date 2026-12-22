/* global usedName, unusedName, writable:writable, Math:off, JSON:off -- the scope owner's and
   the TypeScript owner's commentGlobals option (STATUS decision 10); off by default */
/* globals repeated, usedName */
/*global spaced */
// global notAComment

usedName()
writable = writable + 1
repeated()
Math.max(1)
export const kind = typeof JSON

export function loops (limit) {
  while (spaced) {
    if (limit) break
  }
  return limit
}

export function calls () {
  const m = globalThis.Reflect
  return m()
}
