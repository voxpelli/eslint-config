// Edge-case fixtures, batch B. One construct per line.
/* eslint-disable */
let a = 1; let b = 2; let c; const o = {}; const e = new Error('x'); const x = 0; const y = 0; const z = 0; const g = 0; const tag = (s) => s;
export function t1 (x) { if (x) x() }
export function t2 (x) { if (true) x() }
export function t3 (x) { if (1 < 2) x() }
export function t4 (x) { if (!0) x() }
export function t5 (x) { if (void x) x() }
export function t6 (x) { if (x = 1) x() }
export function t7 (x) { if ({}) x() }
export function t8 (x) { if (`x`) x() }
export function t9 (x) { if (new Foo()) x() }
export function t10 (x) { if (a in x) x() }
export function t11 (x) { return x ? 1 : 2 }
export function t12 (x) { return 1 ? x : 2 }
export function t13 (x) { while (true) x() }
export function t14 (x) { if (x === 1) x() }
export function t15 (x) { if ((x)) x() }
export function t16 (x) { if (a) x() ; else x() }
export function t17 (x) { if (a) x() }
export function t18 (x) { while (a) x() }
export function t19 (x) { for (;;) x() }
export function t20 (x) { if ([]) x() }
export function t21 (x) { if (typeof x) x() }
export function t22 (x) { if (function () {}) x() }
export function t23 (x) { if (!x) x() }
export function t24 (x) { if (/re/) x() }
export function t25 (x) { if (null) x() }
export function p1 () { Promise.reject() }
export function p2 () { Promise.reject('x') }
export function p3 () { Promise.reject(new Error('x')) }
export function p4 () { Promise.reject(undefined) }
export function p5 () { Promise.reject(e) }
export function p6 () { new Promise((res, rej) => { rej('s') }) }
export function p7 () { new Promise((res, rej) => { rej(new Error()) }) }
export function p8 () { new Promise(function (res, reject) { reject() }) }
export function p9 () { new Promise((res) => { res(1) }) }
export function p10 () { new Promise((res, rej) => { rej(e) }) }
export function p11 () { new Promise((res, rej) => { rej(1 + 2) }) }
export function f1 () { try {} finally { return 1 } }
export function f2 () { try {} finally { throw e } }
export function f3 () { try {} finally { function q () { return 1 } } }
export function f4 () { foo: for (;;) { try {} finally { break foo } } }
export function f5 () { try {} finally { for (;;) { break } } }
export function f6 () { for (;;) { try {} finally { continue } } }
export function f7 () { foo: for (;;) { try {} finally { break foo } } }
export function f8 () { try {} finally { for (;;) { continue } } }
export function f9 () { try {} finally { switch (a) { case 1: break } } }
export function f10 () { try {} finally { lbl: for (;;) { break lbl } } }
export function s1 () { let undefined = 1 }
export function s2 (evalx) {}
export function s3 () { var NaN = 1; let q = 2 }
export function s4 () { let undefined; }
export function s5 () { let argumentsx = 1 }
export function s6 () { function evalx () {} }
export function s7 () { let globalThis = 1 }
export function s8 () { let undef = 1 }
export function r1 () { return /[]/ }
export function r2 () { return /[^]/ }
export function r3 () { return /\[]/ }
export function r4 () { return /[[]]/ }
export function r5 () { return /[\]]/ }
export function r6 () { return /a\x1f/ }
export function r7 () { return /\\x1f/ }
export function r8 () { return /\cJ/ }
export function r9 () { return /\t/ }
export function r10 () { return new RegExp('\x1f') }
export function r11 () { return RegExp('\\x1f') }
export function r12 () { return RegExp('\\\\x1f') }
export function r13 () { return /\u{1f}/ }
export function r14 () { return /\x20/ }
export function r15 () { return /[]/g }
export function m1 (x) {
  if (x)
    x()
}
export function m2 (x) { if (x) x() }
export function m3 (x) { if (x) x(
) }
export function m4 (x) {
  if (x) {
    x()
  }
}
export function m5 (x) { if (x) x(); else
    x() }
export function m6 (x) { if (x) x(); else x() }
export function m7 (x) { while (x)
    x() }
export function m8 (x) {
  for (const k of x)
    x(k)
}
export function m9 (x) { do x(); while (x) }
export function m10 (x) {
  do
    x()
  while (x)
}
export function m11 (x) { for (let i = 0; i < 1; i++) x() }
export function m12 (x) { if (x) ; else x() }
export function m13 (x) { if (x)
  if (x) x() }
export function u1 (x) {
  x
  [0]
}
export function u2 (x) { x[0] }
export function u3 (x) {
  x(
    y)
}
export function u4 (x) {
  x
  (y)
}
export function u5 (x) { x() }
export function u6 (x) {
  x()
  (y)
}
export function u7 (x) {
  x(
    (y))
}
export function u8 (x) {
  tag
  `t`
}
export function u9 (x) { tag`t` }
export function u10 (x) {
  z = x
  /y/g.test(x)
}
export function u11 (x) { z = x / y / g }
