# Notices

`rules.js` ports parts of ESLint 10.16.0's rules `prefer-const`, `no-redeclare`,
`no-use-before-define`, `no-const-assign`, `no-class-assign` and `no-func-assign` (and its
`getModifyingReferences`), and of `no-unused-vars` (`isUsedVariable`, `isReadForItself`,
`getRhsNode`, `isStorableFunction`, `isForInOfRef`, `isExported`, `hasRestSibling`, and its choice of
the reported reference), and of `no-unmodified-loop-condition` (its patterns, `toLoopCondition`,
`hasDynamicExpressions`, `isWriteReference`, `isInLoop`, `hasModifierInLoop` and its groups), and
of `no-import-assign` (`WellKnownMutationFunctions`, `isAssignmentLeft`,
`isOperandOfMutationUnaryOperator`, `isIterationVariable`, `isArgumentOfWellKnownMutationFunction`,
`isMemberWrite`, `getWriteNode` and its messages), and of `no-obj-calls` (its globals and
`getReportNodeName`), with
what they use of `lib/rules/utils/ast-utils.js` (`isInLoop`, `getUpperFunction`,
`getVariableByName`). `model.js` ports one resolution rule from eslint-scope 9.1.2
(`FunctionScope.__isValidResolution`).

`flow.js` ports parts of ESLint 10.16.0: from `lib/rules/no-unreachable.js`, its
`ConsecutiveRange` (how runs of unreachable statements are grouped) and the list of statements it
checks; from `lib/rules/no-fallthrough.js`, its default comment pattern, `getFallthroughComment`,
`hasBlankLinesBetween` and its messages; from `lib/shared/directives.js`, the directive pattern;
from `lib/linter/code-path-analysis/code-path-analyzer.js`, `isIdentifierReference` and the
literal loop tests of `getBooleanValueIfSimpleConstant`; from `lib/rules/array-callback-return.js`,
its `TARGET_METHODS`, `getArrayMethodName`, `fullMethodName` and messages, with what they use of
`lib/rules/utils/ast-utils.js` (`isSpecificMemberAccess`, `getStaticPropertyName`, the head
location of `getFunctionHeadLoc` and the callback cases of `getFunctionNameWithKind`). The path
model itself, one boolean in place of ESLint's code-path segments, is not a port.

`syntax.js` ports ESLint 10.16.0's `no-dupe-keys`, `no-dupe-class-members`,
`no-loss-of-precision`, `no-unexpected-multiline` (its messages and its regex flags pattern),
`no-irregular-whitespace` (its patterns, line scan and `removeWhitespaceError`) and `unicode-bom`,
with `getStaticPropertyName` from `lib/rules/utils/ast-utils.js`.

Neither package is imported. Their licences:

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

## eslint-scope (BSD-2-Clause)

```text
Copyright JS Foundation and other contributors, https://js.foundation
Copyright (C) 2012-2013 Yusuke Suzuki (twitter: @Constellation) and other contributors.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

  * Redistributions of source code must retain the above copyright
    notice, this list of conditions and the following disclaimer.
  * Redistributions in binary form must reproduce the above copyright
    notice, this list of conditions and the following disclaimer in the
    documentation and/or other materials provided with the distribution.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE
ARE DISCLAIMED. IN NO EVENT SHALL <COPYRIGHT HOLDER> BE LIABLE FOR ANY
DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF
THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

`rules.js` also ports, for `no-obj-calls`, the part of `ReferenceTracker` in
@eslint-community/eslint-utils 4.10.1 that follows global references (`iterateGlobalReferences`,
`_iterateVariableReferences`, `_iteratePropertyReferences`, `_iterateLhsReferences`,
`isPassThrough`, `isModifiedGlobal`). The package is not imported. Its licence:

```text
MIT License

Copyright (c) 2018 Toru Nagashima

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

`../comment-globals.js`, shared by both owners, ports ESLint 10.16.0's reading of `global`
comments (`SourceCode#applyInlineConfig`, `normalizeConfigGlobal`, ast-utils'
`getNameLocationInGlobalDirectiveComment`; MIT, as above) and, from @eslint/plugin-kit 0.7.3,
`ConfigCommentParser#parseDirective`, `#extractDirectiveComment` and `#parseStringConfig`
(Apache-2.0; the licence is in `LICENSE-plugin-kit-Apache-2.0.txt` beside this file, and the
package has no NOTICE file). Changed from the originals: rewritten over TypeScript's comment
ranges and reduced to `global` and `globals` comments. Neither package is imported.
