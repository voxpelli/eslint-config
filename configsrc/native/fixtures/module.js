// Edge-case fixtures for the differential test. Each line is one case; agreement is
// measured per (file, line), so keep at most one construct of interest per line.
/* eslint-disable */
const a = 1; const b = 2; let c; const o = {}; const s = 'x'
debugger
if (a == b) c = 1
if (a != b) c = 2
if (a == null) c = 3
if (null != a) c = 4
if (typeof a == 'number') c = 5
export function caller () { return arguments.callee }
export function callerOk () { return arguments.length }
c = o.__proto__
c = o['__proto__']
c = o.__iterator__
c = { __proto__: null }
new Map()
;(new Set())
c = new Map()
new Map().set(1, 2)
c = new String('x')
c = new Number(1)
export function shadowed (String) { return new String('x') }
c = new Array()
c = new Array(3)
c = new Array(1, 2)
c = Array(1, 2)
c = Array(5)
c = new Array(...[1])
c = new Object()
c = new Object
c = Object()
c = Object(1)
c = new Function('a', 'return a')
c = Function('return 1')
c = a === -0
c = a > -0.0
c = a === 0
c = !a in o
c = !(a in o)
c = (!a) in o
c = !a instanceof Object
c = 'Hello ${name}'
c = `Hello ${s}`
c = "costs ${5}"
c = 'a\
b'
c = void 0
lbl: for (;;) { break lbl }
for (;;) { continue }
c = Symbol()
c = Symbol('desc')
switch (a) { default: break; case 1: }
switch (a) { case 1: break; default: }
switch (a) {
  case 1: break
  case 2: break
  case 1: break
}
c = a === a
c = a.b === a.b
c = a === b
c = c
c ||= c
c = a ? true : false
c = a ? a : b
c = a ? b : c
c = o.hasOwnProperty('x')
c = Object.prototype.hasOwnProperty.call(o, 'x')
c = o['isPrototypeOf'](o)
const {} = o
const [] = []
const { x: x } = o
const { y: z } = o
if (a == undefined) c = 6
c = [NaN].indexOf(NaN)
c = a === NaN
c = a === Number.NaN
switch (NaN) { case NaN: break }
c = isNaN(a)
c = new Symbol()
c = new BigInt(1)
var v = 1
for (var i in o) c = i
for (var j = 0; j < 1; j++) c = j
let u = undefined
var w = undefined
const k = undefined
export { s as s }
export { a as aa }
