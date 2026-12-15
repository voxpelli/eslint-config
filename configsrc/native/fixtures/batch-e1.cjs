'use strict'; // directive
'use asm'; // directive (still in the prologue)
// comment between
'another_directive'; // directive
const fnc = require('x');
'not a directive'; // bad
fnc();
'late'; // bad
function scoped() {
  'use strict'; // directive
  fnc();
  'late in function'; // bad
}
const arrowFn = () => {
  'use strict'; // directive
  'two'; // directive
};
const methods = {
  m() {
    'use strict'; // directive
    ('paren'); // bad
  },
};
class Cls {
  m() {
    'x'; // directive
    fnc;  // bad
  }
}
(function () {
  'use strict'; // directive
})();
async function asyncFn() {
  'use strict'; // directive
  await fnc;
}
function* genFn() {
  'use strict'; // directive
  yield fnc;
}

// camelcase: redeclarations (ESLint reports only the first declaration)
var redeclared_var;
var redeclared_var; // allowed
var redeclared_var = 1; // allowed
var first_decl = 1, first_decl = 2; // second allowed

// no-global-assign in a script: top-level declarations are local to a CommonJS module
var Object = 1;
Object = 2; // allowed (shadowed by the module-level var)
function localAssign() {
  Array = 1; // bad
  var Function = 1;
  Function = 2; // allowed
}
module.exports = scoped;
exports.x = 1;
module = {}; // bad
require = fnc; // bad
__dirname = ''; // bad
__filename++; // bad
this.x = 1;
arguments_ok = 1;

// no-ex-assign
try {} catch (err) { err = 1; } // bad
try {} catch (err) { var err; err = 2; } // bad (the var is hoisted, the assignment is a write to the catch parameter)
