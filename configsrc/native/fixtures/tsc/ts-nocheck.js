// A file that opts out of type checking still gets linted: ESLint reports both lines below.
// @ts-nocheck
export const value = missingName
export class Derived extends Object { constructor () { this.a = 1; super() } }
