// Runs in its own process (the @voxpelli/eslint-config default export is computed once
// per process at import time, from process.cwd()). Prints a normalized JSON report of
// what real ESLint does in the current working directory.
//
// Usage: node eslint-probe.js <eslint-package-dir> <project-root> <json-files> [override-config]
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [eslintHome, projectRoot, filesJson, overrideConfigFile] = process.argv.slice(2);
if (!eslintHome || !projectRoot || !filesJson) throw new Error('usage');

const require = createRequire(path.join(eslintHome, 'package.json'));
const { ESLint } = await import(pathToFileURL(require.resolve('eslint')).href);

/** @type {string[]} */
const files = JSON.parse(filesJson);

/** @param {string} value */
const relativize = (value) => value.split(projectRoot).join('<root>');

/**
 * JSON-safe projection of a calculated config: functions, parsers and plugins are
 * reduced to identities (name/version), absolute project paths to <root>.
 *
 * @param {any} config
 */
function normalizeConfig (config) {
  if (!config) return null;
  const seen = new WeakSet();
  /** @param {unknown} value @returns {unknown} */
  const safe = (value) => {
    if (typeof value === 'function') return '[function]';
    if (typeof value === 'string') return relativize(value);
    if (!value || typeof value !== 'object') return value;
    if (seen.has(value)) return '[circular]';
    seen.add(value);
    if (Array.isArray(value)) return value.map(item => safe(item));
    /** @type {Record<string, unknown>} */
    const out = {};
    for (const key of Object.keys(value).sort()) out[key] = safe(/** @type {Record<string, unknown>} */ (value)[key]);
    return out;
  };
  const { languageOptions = {}, plugins = {}, ...rest } = config;
  const { globals = {}, parser, ...otherLanguageOptions } = languageOptions;
  return {
    ...(/** @type {object} */ (safe(rest))),
    languageOptions: {
      ...(/** @type {object} */ (safe(otherLanguageOptions))),
      globals: safe(globals),
      parser: parser ? `${parser.meta?.name ?? '?'}@${parser.meta?.version ?? '?'}` : null,
    },
    plugins: Object.keys(plugins).sort().map(name => `${name}=${plugins[name]?.meta?.name ?? '?'}@${plugins[name]?.meta?.version ?? '?'}`),
  };
}

const eslint = new ESLint({ cwd: process.cwd(), fix: true, ...overrideConfigFile ? { overrideConfigFile } : {} });
/** @type {any[]} */
const fixing = await eslint.lintFiles(['.']);

/** @type {Record<string, unknown>} */
const report = {
  configFile: (await eslint.findConfigFile()) ? relativize(/** @type {string} */ (await eslint.findConfigFile())) : null,
  configs: {},
  cwd: relativize(process.cwd()),
  eslintVersion: ESLint.version,
  ignored: {},
  results: fixing
    .map(result => ({
      file: relativize(result.filePath),
      messages: result.messages.map((/** @type {any} */ message) => ({
        column: message.column,
        line: message.line,
        message: message.message,
        ruleId: message.ruleId,
        severity: message.severity,
      })),
      output: result.output ?? null,
    }))
    .sort((/** @type {{ file: string }} */ a, /** @type {{ file: string }} */ b) => a.file.localeCompare(b.file)),
};
for (const file of files) {
  const absolute = path.join(projectRoot, file);
  /** @type {Record<string, unknown>} */ (report['ignored'])[file] = await eslint.isPathIgnored(absolute);
  /** @type {Record<string, unknown>} */ (report['configs'])[file] = normalizeConfig(await eslint.calculateConfigForFile(absolute));
}
process.stdout.write(JSON.stringify(report));
