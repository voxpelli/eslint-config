// no-redeclare ({ builtinGlobals: false }), in a CommonJS script. One construct per line.
var r1; var r1
function r2 () {} var r2
function r3 (a) { var a; return a }
function r4 () { try {} catch (e) { var e } }
function r5 () { { function g () {} } { function g () {} } }
function r6 () { var x = 1, x = 2; return x }
switch (r1) { case 1: var s7; break; case 2: var s7 }
module.exports = { r2, r3, r4, r5, r6 }
