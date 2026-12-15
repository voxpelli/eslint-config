export const o1 = { set 1 (v) {} }
export const o2 = { set [k] (v) {} }
export const o3 = { set '' (v) {} }
export const o4 = { set x (v) {}, get 'x' () { return 1 } }
export const o5 = { get 1 () { return 1 }, set 1 (v) {} }
export class C1 { set #x (v) {} }
export class C2 { static set 1 (v) {} }
export class C3 { set 'y' (v) {} get y () { return 1 } }
export class C4 { set #z (v) {} get #z () { return 1 } }
export class C5 { static set [k] (v) {} }
