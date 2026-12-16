// Script-mode case: a function redeclared by var (a syntax error in a module).
function my_fn () {}
var my_fn
module.exports = { my_fn }
