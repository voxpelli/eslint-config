// Dogfooding: ConfigSrc is linted with the @voxpelli/eslint-config of the checkout it lives in.
import { voxpelli } from '../index.js';

export default [
  ...voxpelli({
    cliFiles: ['bin/**/*.js', 'tools/build-spec-page.js', 'native/tools/**/*.js', 'test/helpers/crash-sync.js', 'test/integration/helpers/*.js', 'examples/**/*.js'],
    ignores: ['conformance/**', 'native/fixtures/**', 'native/experiments/*/fixtures/**', 'native/neostandard/**', 'native/voxpelli/**', 'native/voxpelli-nostyle/**', 'sdk/**', 'site/**'],
  }),
  {
    // JSON state, journals, fixtures and the LSP wire protocol distinguish null from
    // absence; null is part of these data formats, not an accidental sentinel.
    rules: { 'unicorn/no-null': 'off' },
  },
];
