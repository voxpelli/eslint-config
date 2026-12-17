export const d1 = { x: 1, x: 2 }
export const d3 = { 'x': 1, x: 2 }
export const d3b = { x: 1, "x": 2 }
export const d3c = { 'x': 1, "x": 2 }
export const d4 = { x: 1, ['x']: 2 }
export const d4b = { [`x`]: 1, x: 2 }
export const d5 = { 1: 1, '1': 2 }
export const d5b = { 1: 1, 1.0: 2 }
export const d6 = { x: 1, x() {} }
export const d6b = { 'x': 1, get x () { return 1 } }
export const d7 = { get x () { return 1 }, set 'x' (v) {} }
export const d8 = { x, 'x': 1 }
export const p2 = { __proto__: null, __proto__ () {} }
export const p3 = { ['__proto__']: null, __proto__: 1 }
export const e1 = { '': 1, '': 2 }
export const n1 = { a: { x: 1 }, x: 2 }
export const g1 = {
  x: 1,
  get
  x () { return 1 }
}
const { y, y: z } = {}
