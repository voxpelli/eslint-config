if ((a, b, 1)) x
if (`a${b}`) x
if (a ||= true) x
function f (undefined) { if (undefined) x }
switch (x) {
  case 1:

  case 2:
    // own line
  case 3: // trailing
  case 4:
    /* block */
  case 5:
    foo()
}
