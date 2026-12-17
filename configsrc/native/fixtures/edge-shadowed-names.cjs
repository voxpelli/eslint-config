'use strict'
// Script-mode twins: names that a module cannot bind.

// no-undef-init: undefined as a local binding
function undefinedParam (undefined) {
  let x = undefined
  return x
}
let y = undefined

module.exports = { undefinedParam, y }
