// no-this-before-super. One construct per class.
class Base { constructor (value) { this.value = value } }
export class A1 extends Base { constructor () { this.a = 1; super() } }
export class A2 extends Base { constructor () { super.m(); super() } }
export class A3 extends Base { constructor () { super(this.x) } }
export class A4 extends Base { constructor (p = this.x) { super(p) } }
export class A5 extends Base { constructor (flag) { if (flag) super(); this.a = 1 } }
export class A6 extends Base { constructor (flag) { if (flag) { super() } else { super(1) } this.a = 1 } }
export class A7 extends Base { constructor () { for (const x of []) { super(x) } this.a = 1 } }
export class A8 extends Base { constructor () { try { super() } finally { this.a = 1 } } }
export class A9 extends Base { constructor () { const f = () => this.a; super(); f() } }
export class A10 extends Base { constructor () { const f = () => this.a; f(); super() } }
export class A11 extends Base { constructor () { function g () { return this } g(); super() } }
export class A12 extends null { constructor () { this.a = 1 } }
export class A13 extends undefined { constructor () { this.a = 1; super() } }
export class A14 extends Base { constructor () { super(); this.a = 1 } }
export class A15 extends Base { constructor () { this.a = 1 } }
export class A16 extends Base { constructor (flag) { flag && super(); this.a = 1 } }
export class A17 extends Base { constructor () { super(super.x) } }
export class A18 extends Base { constructor () { const o = { m () { return this } }; o.m(); super() } }
export class A19 extends Base { constructor () { class Inner { constructor () { this.i = 1 } } this.inner = new Inner(); super() } }
export class A20 extends Base { constructor () { switch (1) { case 1: super(); break; default: super(2) } this.a = 1 } }
export class A21 extends Base { constructor () { try { this.a = 1 } catch { super() } } }
