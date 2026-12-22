// A top-level await is the operator here too, as ESLint reads a .cjs file: no call follows it.
await // c
(async () => {})()
module.exports = 1
