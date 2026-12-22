# Notices

`reach.mjs` ports parts of ESLint 10.16.0: from `lib/rules/no-unreachable.js`, its
`ConsecutiveRange` (how runs of unreachable statements are grouped) and the list of statements it
checks; from `lib/rules/no-fallthrough.js`, its default comment pattern, `getFallthroughComment`
and `hasBlankLinesBetween`; from `lib/shared/directives.js`, the directive pattern; and from
`lib/linter/code-path-analysis/code-path-analyzer.js`, `isIdentifierReference` and the literal
loop tests of `getBooleanValueIfSimpleConstant`; from `lib/rules/array-callback-return.js`, its
`TARGET_METHODS` and `getArrayMethodName`, with what they use of `lib/rules/utils/ast-utils.js`
(`isSpecificMemberAccess`, `getStaticPropertyName`, and the head location of
`getFunctionHeadLoc`). The path model itself, one boolean in place of
ESLint's code-path segments, is not a port. ESLint is not imported by `reach.mjs` (`cases.mjs`
and the measurement use it as the referee). Its licence:

## ESLint (MIT)

```text
Copyright OpenJS Foundation and other contributors, <www.openjsf.org>

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```
