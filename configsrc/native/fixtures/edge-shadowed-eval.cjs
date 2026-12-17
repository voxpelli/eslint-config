// Sloppy-mode script: eval can be a local binding here.

function evalParam (eval) {
  return eval('1')
}
function evalVar () {
  var eval = function () {}
  return eval('2')
}
function evalMember (window) {
  return window.eval('4')
}
const evalGlobal = eval('3')

module.exports = { evalParam, evalVar, evalMember, evalGlobal }
