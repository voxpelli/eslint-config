// Layer fixtures (ADR 0013): object-shorthand with voxpelli's avoidQuotes, measured by
// `differential.js --layer voxpelli`, and with neostandard's options by the base run.
const a = 1
const undef = { undefined: undefined, 'undefined': undefined }
const base = { a: a, 'a': a, "a": a, b: 2 }
const methods = {
  'quoted' () { return a },
  ['computed'] () { return a },
  async 'asyncQuoted' () { return a },
  * 'generatorQuoted' () { yield a },
  get 'getter' () { return a },
  set 'setter' (value) { this.value = value },
  'usesSuper' () { return super.toString() },
  plain () { return a },
  [`template`] () { return a },
  ['con' + 'cat'] () { return a },
}
class Klass {
  'classMethod' () { return a }
}
export { undef, base, methods, Klass }
