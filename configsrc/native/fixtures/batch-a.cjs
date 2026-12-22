// Edge-case fixtures, batch A (sloppy-mode script). One construct per line.
/* eslint-disable */
var s1 = '\251'
var s2 = 'a\01b'
var s3 = '\0'
var s4 = '\x41'
var s5 = "\7"
{ function inBlock () {} }
{ var v1 = 1 }
{ let l1 = 1 }
{}
if (s1) { var v2 = 2 }
module.exports = { s1, s2, s3, s4, s5, v1, v2 }
