const a = new String('x')
const b = new Number(1)
function f (String) { return new String('x') }
const g = (Boolean) => new Boolean(1)
function h () { var Number = 1; if (a) { return new Number(2) } }
{ let String = 1; new String(3) }
try {} catch (Boolean) { new Boolean(0) }
const k = new Function('a', 'return a')
const l = Function('a', 'return a')
const m = Function.call(null, 'a')
const n = Function['apply'](null, ['a'])
const o = Function?.bind(null)
function p (Function) { return new Function() }
const q = new Function
foo(new Function('x'))
