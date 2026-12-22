// prefer-const ({ destructuring: 'all' }). One construct per line.
export function p1 () { let a = 1; return a }
export function p2 () { let a; a = 1; return a }
export function p3 () { let a; if (p1()) { a = 1 } return a }
export function p4 () { let a = 1; a = 2; return a }
export function p5 () { let { a, b } = { a: 1, b: 2 }; b = 3; return a + b }
export function p6 () { let { a, b } = { a: 1, b: 2 }; return a + b }
export function p7 () { let a; return () => { a = 1; return a } }
export function p8 () { for (let a of [1]) { p1(a) } }
export function p9 () { for (let a = 0; a < 1;) { return a } }
export function p10 () { let a; p1(a); a = 1; return a }
export function p11 (x) { let a; [a, x] = [1, 2]; return a + x }
export function p12 () { const o = {}; let a; ({ a, b: o.b } = { a: 1, b: 2 }); return a }
export function p13 () { let a; a ??= 1; return a }
export function p14 () { let a, b = 1; a = 2; return a + b }
// A parenthesized outer name in an array pattern (the parenthesis sweep, 2026-12-22): not reported.
export function p15 (x) { let a; [a, (x)] = [1, 2]; return a + x }
// `arguments` (not a declared name at module level, implicit in a function): reads only.
export function p16 () { let a; a = arguments[0]; return a }
export function p17 () { let b = arguments.length; b += 1; return b }
