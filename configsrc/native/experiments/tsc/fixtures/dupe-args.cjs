// Own fixture for filtered.mjs (sloppy script): no-dupe-args against TS2300.
function shadowedByDeclaration (a) { function a () {} return a }
function shadowedByVar (b) { var b = 1; return b }
function twice (c, c) { return c }
function thrice (d, d, d) { return d }
function twoNames (e, f, e, f) { return e + f }
const expression = function (g, g) { return g }
function
spread (h,
  h) { return h }
module.exports = { expression, shadowedByDeclaration, shadowedByVar, spread, thrice, twice, twoNames }
