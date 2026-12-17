// batch-e1: no-unused-expressions, camelcase, no-ex-assign, no-global-assign.
// Lines that ESLint reports are marked "bad"; the others are exceptions it allows.
import snake_default, { named_import, original_name as renamedImport, plain } from 'mod'; // bad: snake_default, named_import
import * as ns_import from 'mod'; // bad
export { named_import as exported_bad, plain as plainExport }; // bad: named_import ref, exported_bad
export { forwarded_name } from 'mod'; // bad
export { source_name as forwardedOk } from 'mod';
export * as star_export from 'mod'; // bad
export const exported_const = 1; // bad

// ---------------------------------------------------------------- no-unused-expressions
'use strict'; // bad: not in a prologue (imports come first); directives are in batch-e1.cjs
const a = 1;
let b, c, fn, obj, arr;
a; // bad
a, b; // bad
a + b; // bad
a.b; // bad
a?.b; // bad
a?.b.c; // bad
a[0]; // bad
-a; // bad
!a; // bad
typeof a; // bad
void a; // allowed
delete obj.x; // allowed
a++; // allowed
--a; // allowed
a = b; // allowed
a += b; // allowed
a ||= b; // allowed
fn(); // allowed
fn?.(); // allowed
new Fn(); // allowed
new Fn; // allowed
await fn(); // allowed
import('x'); // allowed
a && fn(); // allowed (short-circuit)
a || fn(); // allowed
a ?? fn(); // allowed
a && b; // bad
a && (b); // bad
a && fn() && b; // bad
a && (fn() || b); // allowed
a ? fn() : fn(); // allowed (ternary)
a ? fn() : b; // bad: the alternate is useless
a ? b : c; // bad
a ? b : fn(); // allowed
a ? (b) : (c); // bad
a ? fn() : (b ? c : fn()); // allowed
a ? fn() : b ? c : d; // bad
fn`tag`; // allowed (tagged template)
`template`; // bad
`a${b}`; // bad
this; // bad
function* gen() {
  yield 1; // allowed
  yield* gen(); // allowed
}
async function af() {
  await a; // allowed
  await a.b; // allowed
}
class K {
  static {
    'use strict'; // bad: static blocks have no directive prologue
  }
  m() {
    'use strict'; // directive
    'second'; // directive (still in the prologue)
    fn();
    'late'; // bad
  }
}
function withDirectives() {
  'use strict'; // directive
  // comment between directives
  'use asm'; // directive
  fn();
  'after'; // bad
  ('paren'); // bad
}
const arrowDirective = () => {
  'use strict'; // directive
  'x'; // directive
  (a); // bad
};
function parenFirst() {
  ('use strict'); // bad: parenthesized is not a directive
  'later'; // bad: prologue was broken
}
{
  'in block'; // bad
}
if (a) 'in if'; // bad
if (a) fn(); else a; // bad
(a); // bad
(a, b); // bad
(a = b); // allowed
((a)); // bad
(fn()); // allowed
(function () {}); // bad
(() => {}); // bad
(class {}); // bad
(function () {})(); // allowed
(() => {})(); // allowed
!function () {}(); // bad
+function () {}(); // bad
[]; // bad
[a, b]; // bad
({}); // bad
({ a }); // bad
/re/; // bad
1; // bad
null; // bad
true; // bad
undefined; // bad
'str'; // bad
import.meta; // bad
import.meta.url; // bad
function nt() { new.target; } // bad (new.target)
a
  ? fn()
  : b; // bad (reported at the first line of the statement)
a &&
  b; // bad
for (;;) { a; break; } // bad
switch (a) { case 1: b; } // bad
label_ok: fn();
x: a; // bad
try { a; } catch { b; } finally { c; } // bad x3
do a; while (b); // bad

// ---------------------------------------------------------------- camelcase
function snake_function(param_one, paramTwo = default_value, { destructured_name, other: renamed_name, ok = 1 } = {}, [array_name], ...rest_args) { // bad: snake_function, param_one, destructured_name, renamed_name, array_name, rest_args; default_value is a default (skipped)
  return param_one + rest_args + array_name;
}
const camelOk = 1, snake_var = 2; // bad: snake_var
let { destructured_const, key: aliased_const, shorthand_default = 3 } = obj; // bad x3
const [first_item, second_item = first_item] = arr; // bad: first_item, second_item
var old_style = 1, old_style = 2; // bad (first declaration); the second is not reported by ESLint
var CONSTANT_CASE = 1, _leading_ = 2, __dunder__ = 3, $dollar_name = 4, trailing_ = 5, ALL_CAPS_1 = 1, UNSAFE_componentWillMount = 1, UNSAFE_ = 1; // bad: $dollar_name only (_leading_ and trailing_ strip to a plain body)
var a_ = 1, _a = 2, a1_b2 = 3, Mixed_Case = 4, é_ä = 5, A_b = 6, a_B = 7, ΑΒ_Γδ = 8; // bad: a1_b2, Mixed_Case, é_ä, A_b, a_B, ΑΒ_Γδ
class snake_class {} // bad
const classExpr = class snake_expr {}; // bad
const fnExpr = function named_expr() {}; // bad
const arrow = (arrow_param) => arrow_param; // bad x2
const arrow2 = arrow_only => 1; // bad
try {} catch (caught_error) { caught_error; } // bad x2
try {} catch ({ message_text }) {} // bad
snake_var; // bad (reference)
snake_var = 1; // bad
snake_var++; // bad
snake_function(snake_var); // call and argument: only the declaration of snake_function is reported; snake_var arg skipped
new snake_class(snake_var); // new and argument: skipped
snake_function?.(); // skipped
(snake_function)(); // callee in parentheses: skipped
fn(...snake_var); // bad: spread
fn((snake_var)); // skipped (parenthesized argument)
fn(snake_var + 1); // bad
fn(a, snake_var, b); // skipped
fn({ snake_var }); // bad (shorthand property reference)
fn([snake_var]); // bad
snake_function`tagged`; // bad (not a call)
typeof snake_var; // bad
snake_var.property; // bad
snake_var[0]; // bad
`${snake_var}`; // bad
fn(function (x = snake_var) {}); // default value on the right: skipped
fn(function ({ y = snake_var }) {}); // skipped
fn(function ([z = (snake_var)]) {}); // skipped
[snake_var = 1] = arr; // bad: assignment target
({ snake_var = 2 } = obj); // bad
({ key: snake_var = snake_var } = obj); // bad (target), right side skipped
const objectLiteral = {
  snake_key: 1, // properties never: allowed
  snake_method() {}, // allowed
  get snake_getter() { return 1; }, // allowed
  [computed_key]: 1, // bad (reference to undeclared name)
  snake_var, // bad (shorthand reference)
  valueKey: snake_var, // bad
};
obj.snake_prop = 1; // allowed
obj.snake_prop; // allowed
obj?.snake_prop; // allowed
this.snake_member = 1; // allowed
class Fields {
  snake_field = 1; // allowed
  static snake_static = 2; // allowed
  snake_method() {} // allowed
  #private_field = 1; // allowed
  #private_method() {} // allowed
  static snake_static_method() {} // allowed
  get snake_accessor() { return this.#private_field; } // allowed
}
fn(undeclared_name); // skipped: argument
undeclared_name; // bad: undeclared reference
undeclared_name = 1; // bad
typeof undeclared_name; // bad
label_one: for (;;) { // bad
  continue label_one; // bad
}
outerLoop: for (;;) { break outerLoop; }
dollar$name_with_underscore; // bad
// snake_comment; and 'string_literal' and /regex_literal/ are fine
const strings = ['string_literal', /regex_literal/, `template_literal`];
const {
  snake_destructured_key: camelAlias, // allowed: the key is a property name
} = obj;
const { 'quoted_key': quotedValue } = obj; // allowed
export default function default_function() {} // bad
export { snake_var }; // bad (reference and exported name)
export { snake_var as camelExport }; // bad (reference)
export { camelOk as exported_alias }; // bad (exported name)
for (const loop_item of arr) {} // bad
for (loop_target of arr) {} // bad
for (const key_name in obj) {} // bad
function paramOverride(UNSAFE_param, other_UNSAFE_x) {} // bad: other_UNSAFE_x only
UNSAFE_componentWillMount; // allowed (allow list)
UNSAFE_x_y; // allowed (allow list)

// ---------------------------------------------------------------- no-ex-assign
try {} catch (e) { e = 1; } // bad
try {} catch (e) { e += 1; } // bad
try {} catch (e) { e++; } // bad
try {} catch (e) { --e; } // bad
try {} catch (e) { [e] = arr; } // bad
try {} catch (e) { ({ e } = obj); } // bad
try {} catch (e) { ({ x: e } = obj); } // bad
try {} catch (e) { for (e of arr); } // bad
try {} catch (e) { for (e in obj); } // bad
try {} catch (e) { e ||= 1; } // bad
try {} catch (e) { if (a) { e = 2; } } // bad
try {} catch (e) { fn(() => { e = 3; }); } // bad
try {} catch ({ message }) { message = 1; } // bad
try {} catch ({ cause: reason }) { reason = 1; } // bad
try {} catch ([first]) { first = 1; } // bad
try {} catch (e) { try {} catch (f) { e = 2; } } // bad
try {} catch (e) { try {} catch (e) { e = 2; } } // bad
try {} catch (e) { var e = 1; } // allowed (initializer)
try {} catch (e) { for (var e of arr); } // allowed
try {} catch (e) { e.x = 1; x = e; } // allowed
try {} catch (e) { e[0] = 1; } // allowed
try {} catch (e) { function shadowed(e) { e = 1; } } // allowed
try {} catch (e) { const shadowedArrow = (e) => { e = 1; }; } // allowed
try {} catch (e) { const shadowedArrow2 = e => { e = 1; }; } // allowed
try {} catch (e) { { let e = 0; e = 1; } } // allowed
try {} catch (e) { { const [e] = arr; e; } } // allowed
try {} catch (e) { function inner() { var e; e = 1; } } // allowed
try {} catch (e) { const other = { e: 1 }; other.e = e; } // allowed
try {} catch (e) { void e; } catch_ok: ; // allowed
try {} catch { let e; e = 1; } // allowed: no parameter
let notCaught = 1;
notCaught = 2; // allowed

// ---------------------------------------------------------------- no-global-assign
Object = 1; // bad
Array += 1; // bad
Math++; // bad
--JSON; // bad
[Promise] = arr; // bad
({ Map } = obj); // bad
({ key: Set } = obj); // bad
for (Number of arr); // bad
for (String in obj); // bad
process = {}; // bad
console = { log() {} }; // bad
require = fn; // bad
module = {}; // bad
window = 1; // bad
document = 1; // bad
navigator = 1; // bad
undefined = 1; // bad
NaN = 1; // bad
globalThis = 1; // bad
Object ||= 1; // bad
Object.prototype.x = 1; // allowed (member write)
Object.x = 1; // allowed
window.foo = 1; // allowed
exports = 1; // allowed (writable global)
exports.x = 1; // allowed
customGlobal = 1; // allowed (not a configured global)
(0, Object).x = 1; // allowed
function shadowParam(Promise) { Promise = 1; } // allowed
function shadowVar() { var JSON; JSON = 2; } // allowed
function shadowFn() { function Symbol() {} Symbol = 3; } // allowed
{ const Reflect = 1; Reflect = 2; } // allowed
{ let Proxy; Proxy = 2; } // allowed
const arrowShadow = (Intl) => { Intl = 1; }; // allowed
try {} catch (Error) { Error = 1; } // allowed (catch parameter shadows)
const objectOk = { Object: 1 }; // allowed
