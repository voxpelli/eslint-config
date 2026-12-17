{
  const a = [/* c */ 1, 2]
  const b = [1, 2 /* c */]
  const c = [/*a*/ /*b*/ 1]
  const d = [/* a */]
  const e = [a /* c */]
  const [f, /* c */ g] = a
  const [/* c */ h] = a
  const [i /* c */] = a
  const ok2 = [1, 2]
  const ok3 = []
  const ok4 = [/* c */]
  const ok5 = [
    /* c */ 1,
    2, /* d */
  ]
  const ok6 = [
    1, // x
    2,
  ]
  const ok7 = [[1, 2], [3]]
  const ok8 = [, a]
  const ok9 = [/a /, b]
  const bad1 = [/a/ /* c */]
  const bad2 = [x, /re/ /* c */]
  for (const [k, /* c */ v] of a) f(k, v)
  ;[a, /* c */ b] = [b, a]
  const bad3 = [
    function () {
      return 1
    }, /* c */
  ]
  const bad4 = [1, 2].map(x => [x /* c */])
  const bad5 = [`a`, /* c */ 'b' /* d */]
}
{
  if (a) {
    b()
  } // c
  else {
    c()
  }
  if (a) {
    b()
  } else if (b) {
    c()
  } // x
  else {
    d()
  }
  if (a) { for (var i in o) f() }
  else g()
  if (a) { for (var i in o) f() }
  else if (b) { for (var j in o) g() }
  else h()
  if (a) { while (x) f() }
  else if (b) g()
  try {
    a()
  } // c
  catch (e) {
    b()
  } // y
   finally {
    c()
  }
  try {
    a()
  } /* c
 d */ catch (e) {
    b()
  }
  if (a) {
    b()
  } /* c */ else {
    c()
  }
  if (a) {
    b()
  } else {
    c()
  }
  if (a) b()
  else c()
  try {
    a()
  } catch (e) {
    b()
  } finally {
    c()
  }
  if (a) { for (var i in o) f() }
  else g()
  class Long
    extends Base.WithNamespace.AndMore.AndMoreStuffToMakeTheHeaderMuchTooLongForOneLineAtAllCosts.Andmoreandmore
  {
    m () {}
  }
  const X = class Long2
    extends Base.WithNamespace.AndMore.AndMoreStuffToMakeTheHeaderMuchTooLongForOneLineAtAllCosts.Andmoreandmore
  {
    m () {}
  }
  class Short extends Base {
    m () {}
  }
  switch (a) {
    case 1:
      break
  }
}
{
  const a = b && c || d
  const b2 = b || c && d
  const c2 = b && c || d && e
  const d3 = (b && c) || d
  const e4 = b || (c && d)
  const f5 = b && c && d
  const g6 = b || c || d
  const h7 = a == b < c
  const i8 = a < b == c
  const j9 = a === b !== c
  const k10 = a < b > c
  const l11 = a in b && c
  const m12 = a instanceof b in c
  const n13 = a + b * c
  const o14 = a & b | c
  const q16 = a ? b && c || d : e
  const r17 = a == b && c
  const s18 = a < b || c
  const t19 = !a || b && c
  const u20 = a &&
      b ||
    c
  const v21 = a ||
    b &&
      c &&
      d ||
    e
  function f () {
    return a && b || c
  }
  if (a || b && c) f()
  const w22 = (a || b && c) && d
  const x23 = a == b < c > d
}
{
  a ? (function () {}) : (() => {})
  w = (a) => (b) => (() => {})
  if ((function () {})) a()
  if ((() => {})) a()
  function g1 () {
    return (function () {})
  }
  function g2 () {
    return (() => {})
  }
  !(function () {})
  !(function () {})()
  void (function () {})
  typeof (function () {})
  typeof (() => {})
  ;(function () {})()
  ;(function () {}).call(this)
  w = (function () {}).call(this)
  w = (function () {})()
  w = (() => {})()
  w = (function () {}) || a
  w = a || (function () {})
  w = a || (() => {})
  w = (function () {}).x
  w = (() => {}).x
  w = new (function () {})()
  w = new (() => {})()
  w = a`${(function () {})}`
  w = `${(() => {})}`
  w = [...(function () {})]
  w = { ...(function () {}) }
  w = async () => (function () {})
  w = async () => (() => {})
  class K extends (function () {}) {}
  class K2 {
    x = (function () {})

    static y = (() => {})
  }
  switch ((function () {})) {
    case (function () {}):
  }
  throw (function () {})
  async function ga () {
    w = await (function () {})
  }
  function* gg () {
    yield (function () {})
  }
  for (const x of (function () {}));
  for (const x in (function () {}));
  while ((function () {}));
  w = a ? 1 : (function () {})
  w = (function () {}) ? 1 : 2
  w = (() => {}) ? 1 : 2
  w = `a${(function () {})}`
  ;(() => {})
  ;(() => {}), a
  ;(function () {}), a
  w = a, (function () {})
  w = (function () {}) + 1
  w = 1 + (() => {})
  w = (function () {})[0]
  w = (function () {}).length
  w = /** @type {Fn} */ (function () {})
  w = /* plain */ a ? (function () {}) : 1
  w = a
    ? /** @type {Fn} */ (() => {})
    : (() => {})
}
{
  const a = x ? y : z
  const b = x ? y : function () {
    return 1
  }
  const c = x
    ? y
    : function () {
      return 1
    }
  const d = x ? { a: 1 } : {
    b: 2,
  }
  const e = x
    ? { a: 1 }
    : {
      b: 2,
    }
  const f = x
    ? y
    : {
      b: 2,
    }
  const g = x
    ? y
    : {
      b: 2,
    }
  const h = x ? y : z ? w : function () {
    return 1
  }
  const i = x
    ? y
    : z
    ? w
    : {
      b: 2,
    }
  const j = x
    ? y
    : z
    ? w
    : {
      b: 2,
    }
  const k = (x || y) ? z : {
    b: 2,
  }
  const l = x ? (y, z) : [
    1,
  ]
  const m = x ? y : z
  const n = x?.a ? y : {
    b: 2,
  }
  const o = x ?? w ? y : {
    b: 2,
  }
  const p = f(x)
    ? [
      1,
    ]
    : 2
  const q = f(
      x
    )
    ? y
    : z
  const r = x ? y : z // c
}
{
  const a = function () {}()
  const b = !function () {}()
  const c = function () {}.call(this)
  const d = function () {}.apply(this, [])
  const e = function* () {}()
  const f = async function () {}()
  const g = function () {}()
  const h = (function () {})()
  const i = (function () {}).call(this)
  const j = function () {}.call(this)
  const k = foo(function () {}())
  const l = foo(a, function () {}())
  const m = foo(function () {}(), a)
  const n = new Foo(function () {}())
  const o = function () {}['call'](this)
  const p = function () {}.bind(this)()
  const q = (() => {})()
  const r = (a, function () {}())
  const s = cond ? function () {}() : 1
  const t = function () {}?.call(this)
  if (function () {}()) a()
  while (function () {}()) a()
  for (function () {}();;) a()
  const u = () => function () {}()
  const v = [function () {}()]
  const w = foo(/* c */ function () {}() /* d */)
  const x = function f () {}.call(this)
  const y = function () {}.toString()
  const z = function () {}[a]()
}
