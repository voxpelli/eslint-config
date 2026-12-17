// Edge-case fixtures, batch C (CommonJS). One construct per line.
/* eslint-disable */
var f = function () {}, o = {}, p = {}, cb = function () {};
exports.a1 = function () { Array.prototype.foo = 1 }
exports.a2 = function () { Object.prototype.bar = __dirname }
exports.p1 = function () { return __dirname + '/x' }
exports.p2 = function () { return __filename + "a" }
exports.p3 = function () { return __dirname + '/' + f }
exports.p4 = function () { return __dirname + path.sep + 'q' }
exports.p5 = function () { return 'x' + __dirname + '/' }
exports.p6 = function () { return `${__dirname}/w` }
exports.p7 = function () { return `${__dirname}x` }
exports.p8 = function () { return __dirname }
exports.p9 = function () { return __dirname + f }
