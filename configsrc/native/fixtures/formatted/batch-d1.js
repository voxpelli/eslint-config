// quote-props
const qp1 = { a: 1, 'b-c': 2, class: 3, null: 4, true: 5, NaN: 6, _x$: 7 }
const qp2 = {
  '12': 1,
  '1.5': 2,
  '0': 3,
  '0.000001': 4,
  '1.50': 5,
  '010': 6,
  '1e3': 7,
  '0x10': 8,
  '-1': 9,
  '': 10,
  ' a': 11,
}
const qp3 = {
  a: 1,
  b () {},
  ['c']: 2,
  d: 3,
  get e () {
    return 1
  },
}
const { 'default': qp4, 'with-dash': qp5 } = qp1
class QpClass {
  'a' = 1

  b () {}
}
const qp6 = { 123456789012345: 1, é: 2, '1a': 3, 'a.b': 4, '.5': 5, '5.': 6 }

// quotes
const q1 = `plain`
const q2 = `it's`
const q3 = `a "b" c`
const q4 = `line one
line two`
const q5 = `escaped \
continuation`
const q6 = `value ${q1}`
const q7 = String.raw`tagged`
const q8 = fn(`arg`)
const q9 = tag`x`
const q10 = `a\\
b`
const q11 = `a\\\
b`
const q12 = ``
const q13 = "it's"
const q14 = 'say "hi"'
const q15 = `${q1}`
const q16 = [`one`, `two`]
const q17 = `\n`
const q18 = `x` + `y`
const q19 = new Foo(`z`)
const q20 = `a${`b`}c`
const q21 = `paren`

// block-spacing
function bs1 () {/* noop */}
const bs2 = () => {/* noop */}
class BsClass {
  static {/* s */}

  m () {/* m */}
}
switch (bs1) {/* sw */}
{/* blk */}
function bs3 () {}
function bs4 () {/* spaced */}
if (bs1) { /* c */ }
else { /* d */ }
function bs5 () {
  /* own line */
}
function bs6 () { // line comment
}
try {
  /* t */
} catch { /* c */ }

// semi-spacing
for (let i = 0;; i++) {}
for (let j = 0;;) {}
for (var k = 0;; k++) {}
for (bs1 = 0;; bs1++) {}
for (;;) {}
for (; bs1 < 3; bs1++) {}
for (; bs1 < 3;) {}
for (let l = 0; l < 3;) {}
for (bs1 = 0, bs2 = 1;; bs1++) {}
for (
  let m = () => {
    return 1
  };;
  m()
) {}

// rest-spread-spacing
const rs1 = [.../* c */ bs1, .../** @type {number[]} */ (bs2), .../* a */ /* b */ bs3, .../* c */ bs4]
const { rs2, .../* c */ rs3 } = rs1
const [rs4, .../* c */ rs5] = rs1
function rs6 (.../* c */ args) {}
const rs7 = { .../* c */ rs1 }
const rs8 = [...rs1, ...rs1]
const rs9 = { ...rs1 }
const rs10 = fn(.../* c */ rs1)
for (let n = 0; /* no condition */; n++) {}
for (bs1 = 0; /* no condition */; bs1++) {}

// spaced-comment
// ok? no
// ok
// ! marker
// !bad marker
///
////
/// plain
// =
// = x
// =x
// ,x
// * x
// *x
// *package x
//
/** jsdoc */
/* ok */
/*bad*/
/*bad start */
/* bad end*/
/*@__PURE__*/ sc1()
/* @__PURE__*/ sc1()
/*! legal */
/*!legal*/
/***/
/**/
/*:*/
/*::*/
/*:: type X = number */
/*::type X = number */
/*flow-include x */
/*,x*/
/*** stars ***/
/*****/
/*
 * multi
 */
/*
multi without star*/
/**
 * doc
 */
/*eslint-disable no-unused-vars*/
sc1(/*a*/ 1, /* b*/ 2, /*c */ 3)
const sc2 = [/*empty*/]
