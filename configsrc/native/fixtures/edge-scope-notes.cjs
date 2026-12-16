// Script-mode case: a function redeclared by var (a syntax error in a module).
function my_fn () {}
var my_fn
var my_var2
function my_var2 () {}

module.exports = { my_fn, my_var2 }
