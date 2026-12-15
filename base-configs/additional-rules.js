import esxPlugin from 'eslint-plugin-es-x';
import securityPlugin from 'eslint-plugin-security';
import unicornPlugin from 'eslint-plugin-unicorn';
import { plugins } from 'neostandard';

/** @satisfies {import('eslint').Linter.Config} */
const additionalCoreRules = {
  name: '@voxpelli/additional/core',
  rules: {
    // Added ESLint core rules
    'arrow-body-style': ['warn', 'as-needed'],
    'func-style': ['warn', 'expression', { 'allowArrowFunctions': true }],
    'no-console': 'warn',
    'no-constant-binary-expression': 'error',
    'no-unsafe-optional-chaining': ['error', { 'disallowArithmeticOperators': true }],
    'no-warning-comments': ['warn', { 'terms': ['fixme'] }],
    'object-shorthand': ['error', 'properties', { 'avoidQuotes': true }],
    'prefer-arrow-callback': 'warn',
    'prefer-destructuring': ['warn', {
      'VariableDeclarator': { 'array': false, 'object': true },
      'AssignmentExpression': { 'array': false, 'object': false },
    }],
    'prefer-object-spread': 'error',
  },
};

/** @satisfies {import('eslint').Linter.Config[]} */
const adaptedUnicornRules = [
  unicornPlugin.configs.recommended,
  {
    name: '@voxpelli/additional/unicorn',
    rules: {
      // Overriding
      'unicorn/catch-error-name': ['error', { name: 'err', ignore: ['^cause$'] }],
      'unicorn/explicit-length-check': 'off',
      'unicorn/no-await-expression-member': 'warn',
      'unicorn/no-negated-condition': 'off',
      'unicorn/numeric-separators-style': 'off',
      'unicorn/prefer-add-event-listener': 'warn',
      'unicorn/prefer-event-target': 'warn',
      'unicorn/prefer-module': 'off',
      'unicorn/prefer-spread': 'warn',
      'unicorn/prefer-string-raw': 'off',
      'unicorn/prefer-string-replace-all': 'warn',
      'unicorn/switch-case-braces': ['error', 'avoid'],

      // New rules from v57-v64 — stylistic/opinionated overrides
      'unicorn/consistent-assert': 'off',
      'unicorn/consistent-template-literal-escape': 'warn',
      'unicorn/isolated-functions': 'warn',
      'unicorn/no-array-reverse': 'warn',
      'unicorn/no-array-sort': 'warn',
      'unicorn/no-immediate-mutation': 'warn',
      'unicorn/prefer-class-fields': 'warn',
      'unicorn/prefer-classlist-toggle': 'warn',
      'unicorn/prefer-import-meta-properties': 'off',
      'unicorn/prefer-response-static-json': 'warn',
      'unicorn/prefer-simple-condition-first': 'warn',
      'unicorn/switch-case-break-position': 'warn',

      // New rules from v65-v80 — conflicts with established conventions
      'unicorn/better-dom-traversing': 'off', // Without type info it flags `.children[0]` on any object, eg. mdast / VNode trees
      'unicorn/consistent-boolean-name': 'off', // Opinionated naming with renaming autofix, same reason as name-replacements
      'unicorn/name-replacements': 'off', // Successor of prevent-abbreviations, which has always been off. Flags `err`, contradicting catch-error-name
      'unicorn/no-asterisk-prefix-in-documentation-comments': 'off', // Strips the `*` prefix of JSDoc blocks (types in js)
      'unicorn/no-computed-property-existence-check': 'off', // Flags the canonical `Symbol.iterator in value` checks
      'unicorn/no-this-outside-of-class': 'off', // Flags mocha `this.timeout()` (mocha/no-mocha-arrows requires `function`) and object literal methods
      'unicorn/no-unnecessary-parameters': 'off', // Infers from local call sites: flags parameters that current callers leave at their default, and `_` placeholders allowed by argsIgnorePattern
      'unicorn/prefer-await': 'off', // Duplicates promise/prefer-await-to-then, would require double disable directives
      'unicorn/prefer-then-catch': 'off', // Contradicts promise/prefer-await-to-then and prefer-await
      'unicorn/single-line-block-comment-style': 'off', // Rewrites `/** @type {X} */` one-liners (types in js)

      // New rules from v65-v80 — stylistic/opinionated overrides
      'unicorn/max-nested-calls': 'warn',
      'unicorn/no-break-in-nested-loop': 'warn',
      'unicorn/no-declarations-before-early-exit': 'warn',
      'unicorn/no-unreadable-for-of-expression': 'warn',
      'unicorn/no-unreadable-object-destructuring': 'warn',
      'unicorn/no-unsafe-string-replacement': 'warn',
      'unicorn/prefer-combined-guards': 'warn',
      'unicorn/prefer-continue': 'warn',
      'unicorn/prefer-default-parameters': 'warn',
      'unicorn/prefer-early-return': 'warn',
      'unicorn/require-array-sort-compare': 'warn', // Consistent with no-array-sort, false positives on string arrays without type info
    },
  },
];

const promiseRecommended = /** @type {{ configs: { 'flat/recommended': import('eslint').Linter.Config } }} */(plugins.promise).configs['flat/recommended'];

/** @satisfies {import('eslint').Linter.Config[]} */
export const additionalStyleRules = [
  {
    name: '@voxpelli/additional/core/style',
    rules: {
      '@stylistic/quote-props': ['error', 'as-needed', { 'keywords': true, 'numbers': true, 'unnecessary': false }],
    },
  },
];

/** @satisfies {import('eslint').Linter.Config[]} */
export const additionalRules = [
  additionalCoreRules,
  ...adaptedUnicornRules,
  securityPlugin.configs.recommended,
  promiseRecommended,
  {
    name: '@voxpelli/additional/misc',
    plugins: {
      'es-x': esxPlugin,
    },
    rules: {
      // Overrides of other extended ESLint rule packages

      'security/detect-object-injection': 'off',
      'security/detect-unsafe-regex': 'off',

      // Additional standalone ESLint rules

      'es-x/no-exponential-operators': 'warn',

      'promise/prefer-await-to-then': 'error',
    },
  },
];
