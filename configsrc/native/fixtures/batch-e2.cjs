// Irregular whitespace fixtures (generated: the characters are literal). Batch E2, no-irregular-whitespace.
/* eslint-disable */
'use strict';
'use strict';  // a directive-like string: skipped (skipStrings)
// ---- reported: code between tokens (one run per line)
var codeA = 1;
var codeB = codeA  + 1;
var codeC = Math.max( 1, 2);
var codeD= 1;
var codeE= 1;
var codeF﻿= 1;
var codeG = 1;
var codeH　= 1;
var codeI = 1;
var codeJ = 1;
var codeK = 1;
var codeL = [1, 2];
if (codeA) { codeB = 1; }
function fnA () {}
// ---- reported: comments
// line comment with nbsp
/* block comment */
// ideographic　space
// zero width​space
// next linechar
// mongolian᠎vowel
var cmtA = 1; // trailing comment
// ---- reported: templates and regular expressions
var tplA = `in template`;
var tplB = ` ${codeA}`;
var tplC = `${codeA + 1}`;
var tplD = String.raw`raw template`;
var reA = /a b/;
var reB = /[ ]/g;
// ---- not reported: strings (skipStrings), including escapes next to them
var strA = 'in string';
var strB = "in string";
var strC = 'zero​width' + 'bom﻿';
var strD = { 'key ': 'value ' };
var strE = 'a\n b';
var strF = require('mod ule');
var strG = 'ok' + 'x y' + codeA;
// ---- regular whitespace only
var plain = 1;   	  var plain2 = 2;
// ---- known gaps (ESLint reports the line the character is on; the port cannot see the line)
var gapTwoRuns = 1; /* two runs on one line */
/* multi-line comment
   second line has a nbsp */
var gapTpl = `first line
second line`;
 var gapIndent = 1;
var gapTrailing = 1; 
var gapOnlyWs = 1;
 
var gapEnd = 2;
