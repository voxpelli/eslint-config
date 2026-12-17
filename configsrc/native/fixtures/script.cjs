// Script-mode (sloppy) edge cases: constructs that are syntax errors in modules.
/* eslint-disable */
var c, o = {}, x = 1
with (o) { c = 1 }
c = 017
c = 0.17
c = 08
delete x
delete o.x
exports = {}
module.exports = exports = {}
c = new require('x')
c = require('x')
function f (String) { return new String('shadowed') }
