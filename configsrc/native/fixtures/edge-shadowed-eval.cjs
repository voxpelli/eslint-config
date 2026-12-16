// Sloppy-mode script: eval can be a local binding here.

function evalParam (eval) {
  return eval('1')
}
function evalVar () {
  var eval = function () {}
  return eval('2')
}
const evalGlobal = eval('3')

module.exports = { evalParam, evalVar, evalGlobal }
