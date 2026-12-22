// Cases from the scope gaps that ports' notes document, one case per line where possible.

// camelcase: ESLint reports a redeclared name once, at its first declaration.
export function camelParam (my_param) {
  var my_param
  return my_param
}
var my_block = 1
{
  var my_block = 2
}
export { my_block }
export const camelArrow = my_one => {
  var my_one
  return my_one
}
export function camelDefault (a = my_def) {
  var my_def
  return a
}
export function camelLetBlock (my_arg) {
  if (my_arg) {
    let my_arg = 1 // a new variable in the block: reported
    return my_arg
  }
}

// n/handle-callback-err: the outer err is never used; an inner binding of the same name is.
export function outerUnused (err) {
  function inner (err) {
    return err
  }
  return inner
}
export function outerArrow (err) {
  return (err) => err
}

// n/no-path-concat: a parameter named __dirname is not the module global.
export function pathParam (__dirname) {
  return __dirname + '/x'
}

export function pathTop () {
  return __filename + '/y'
}

// no-ex-assign: a default value or computed key in a destructuring target is a read.
export function exDefault (obj) {
  try {
    return 1
  } catch (e) {
    ({ a = e } = obj)
    ;({ [e]: obj.b } = obj)
  }
}
var a
