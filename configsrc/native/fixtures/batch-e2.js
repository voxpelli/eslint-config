// Edge-case fixtures, batch E2: no-useless-escape, no-fallthrough, no-unreachable-loop, no-useless-return.
// Irregular whitespace fixtures live in batch-e2.cjs (their characters are generated).
/* eslint-disable */

// ---- no-useless-escape: strings (reported: a, b, d, e, f, g, h, i)
export const sA = 'a\d';
export const sB = "a\-b";
export const sC = 'q\'q';
export const sD = "q\'q";
export const sE = 'q\"q';
export const sF = "q\"q";
export const sG = 'a\/b';
export const sH = 'two \d and \e';
export const sI = 'bq \`';
export const sJ = '\n\r\t\b\f\v\\ \x41 \0 \*';
export const sK = 'line \
continued';
export const sL = '\.';
// ---- no-useless-escape: templates
export const tA = `a\d`;
export const tB = `\``;
export const tC = `\${x}`;
export const tD = `\$x`;
export const tE = `$\{x}`;
export const tF = `\{x}`;
export const tG = `\'`;
export const tH = `\"`;
export const tI = `\$\{x}`;
export const tJ = tag`\d \$x`;
export const tK = tag`${`\d`}`;
export const tL = (`\d`)();
export const tM = `${tK}\{`;
export const tN = `a\/$\{`;
export const tO = `\n\t\\ \x41`;
export const tP = `x\
y`;
export const tQ = a.b`\d`;
export const tR = `\$`;
export const tS = `${tK}\$`;
export const tT = `\$${tK}`;
// ---- no-useless-escape: regular expressions (one report per literal, see note)
export const rA = /\-/;
export const rB = /[\-a]/;
export const rC = /[a\-]/;
export const rD = /[a\-b]/;
export const rE = /\//;
export const rF = /[\/]/;
export const rG = /[\^a]/;
export const rH = /[a\^]/;
export const rI = /[^\^a]/;
export const rJ = /\^\$\.\*\+\?\(\)\[\]\{\}\|\\/;
export const rK = /\d\D\w\W\s\S\b\B\n\r\t\f\v\0\1\cA\x41\k<a>/;
export const rL = /[\d\D\w\W\s\S\b\n\r\t\f\v\0\cA\x41\]\\]/;
export const rM = /\a/;
export const rN = /a\:b/;
export const rO = /[\.]/;
export const rP = /[\B]/;
export const rQ = /[\k]/;
export const rR = /[a\-\-b]/;
export const rS = /\ /;
export const rT = /[\ ]/;
export const rV = /[\-]/u;
export const rW = /[a\-b]/gi;
export const rX = /[\w\-.]+/g;
export const rY = /[^\-a]/;
export const rZ = /a\_b/;
export const r1 = /(?:\#)/;
export const r2 = /\p{L}/u;
export const r3 = /[\[\]]/;
export const r4 = /[\p{L}\-a]/u;
export const r5 = /[\[]/;
export const r6 = /\]/;
export const r7 = /[\\\-]/;
export const r8 = /[\.\*\+]/;
export const r9 = /\-\_/;

// ---- no-fallthrough (a report is on the case line that follows the falling clause)
export function ft01 (x) {
  switch (x) {
    case 1:
      foo();
    case 2: // report
      foo();
      break;
    case 3:
      foo();
    default: // report
  }
}
export function ft02 (x) {
  switch (x) {
    case 1:
      foo();
      // falls through
    case 2:
      foo();
      /* fall through */
    case 3:
      foo();
      // @fallthrough
    case 4:
      foo(); // FALLS THROUGH
    case 5:
      foo();
      // fallsthrough
    case 6:
      foo();
      // falls-through
    case 7: // report (not a fallthrough comment)
      foo();
      // eslint-disable-next-line no-fallthrough
    case 8: // report (a directive)
      foo();
      // falls through
      // another comment
    case 9: // report (the last comment counts)
      break;
  }
}
export function ft03 (x) {
  switch (x) {
    case 1: {
      foo();
      // falls through
    }
    case 2: {
      foo();
    }
    case 3: { // report
      foo();
      /* falls through */
    }
    case 4: {
      foo();
      // falls through
    }
    case 5:
      foo();
      // falls through
      {}
    case 6: // report
    case 7:
    case 8:
      foo();
  }
}
export function ft04 (x) {
  switch (x) {
    case 1:
      return 1;
    case 2:
      throw new Error();
    case 3:
      continue_label: for (;;) { break; }
    case 4: // report (the loop break does not leave the case, this is a labeled loop)
      { foo(); break; }
    case 5:
      { foo(); }
    case 6: // report
      if (x) return 1; else return 2;
    case 7:
      if (x) { return 1; } else if (y) { throw x; } else { break; }
    case 8:
      if (x) return 1;
    case 9: // report
      try { foo(); } catch (e) { return 1; } finally { bar(); }
    case 10: // report (the try block completes)
      try { return 1; } catch (e) { return 2; }
    case 11:
      try { return foo(); } catch (e) { foo(); }
    case 12: // report (the catch block completes)
      try { return 1; } finally { foo(); }
    case 13:
      try { foo(); } finally { return 1; }
    case 14:
      return 1;
      foo();
    case 15:
      foo();
      break;
      foo();
    default:
      foo();
  }
}
export function ft05 (x) {
  for (const a of x) {
    switch (a) {
      case 1:
        continue;
      case 2:
        foo();
      case 3: // report
        foo();
        break;
    }
  }
  switch (x) {
    case 1:
      foo();
    case 2: // report
      switch (y) {
        case 1:
          foo();
        case 2: // report
          break;
      }
  }
}
// Empty clauses fall through silently without a blank line (allowEmptyCase false only reports
// them after a blank line, which is not detectable here, see the note).
export function ft06 (x) {
  switch (x) {
    case 1:
    case 2:
    case 3: {
    }
    case 4: // report (empty block statement, not an empty clause)
      foo();
  }
}
// Not supported by the port (documented gaps): an infinite loop, a never-ending nested switch,
// an empty clause followed by a blank line.
export function ft07 (x) {
  switch (x) {
    case 1:
      for (;;) { foo(); }
    case 2:
      switch (y) {
        case 1: return 1;
        default: return 2;
      }
    case 3:

    case 4: // ESLint reports this line, the port does not
      foo();
  }
}
export function ft08 (x) {
  switch (x) {
    case 1:
      while (true) { foo(); }
    case 2:
      while (true) { if (foo()) break; }
    case 3: // report (the loop can end)
      do { foo(); } while (1);
    case 4:
      while (foo()) { }
    case 5: // report
      for (;;) { for (;;) { break; } }
    case 6:
      foo();
  }
}

// ---- no-unreachable-loop (a report is on the loop line)
export function ul01 (xs, o) {
  for (const x of xs) { return x; } // report
  for (const x of xs) { foo(x); break; } // report
  for (const k in o) return k; // report
  for (let i = 0; i < 3; i++) { throw new Error(); } // report
  while (foo()) { foo(); return 1; } // report
  do { foo(); break; } while (bar()); // report
  for (;;) { break; } // report
  for (const x of xs) { if (x) { return 1; } else { return 2; } } // report
  for (const x of xs) { if (x) return 1; else if (y) return 2; else throw x; } // report
  for (const x of xs) { try { return foo(); } catch (e) { throw e; } } // report
  for (const x of xs) { try { foo(); } finally { return 1; } } // report
  for (const x of xs) { switch (x) { case 1: return 1; default: return 2; } } // report
  for (const x of xs) { while (true) { foo(); } } // report
  for (const x of xs) { { return x; } } // report
  lbl: for (const x of xs) { return x; } // report
}
export function ul02 (xs, o) {
  for (const x of xs) { if (x) { return 1; } }
  for (const x of xs) { foo(x); }
  for (const x of xs) { if (x) continue; return x; }
  for (const x of xs) { if (x) { foo(); } else { continue; } return x; }
  for (const x of xs) { switch (x) { case 1: continue; default: return 2; } }
  for (const x of xs) { switch (x) { case 1: break; default: return 2; } }
  for (const x of xs) { if (x) return 1; }
  while (foo()) { try { return foo(); } catch (e) { foo(); } }
  do { if (foo()) break; return 1; } while (true);
  for (const x of xs) { while (foo()) { continue; } return x; }
  for (const x of xs) { for (const y of x) { continue; } return x; }
  for (const x of xs) { const f = () => { continue_not_valid_here: return 1; }; return f; }
  outer: for (const x of xs) { for (const y of x) { continue outer; } return 1; }
  for (const x of xs) { try { return foo(); } catch (e) { foo(); } }
  for (const x of xs) { try { foo(); } catch (e) { return 1; } }
  for (;;) { foo(); }
  while (true) { foo(); }
}
export function ul03 (xs) {
  outer: for (const x of xs) { for (const y of x) { continue outer; } return 1; }
  for (const x of xs) { outer: for (const y of x) { return 1; } } // report (inner)
  for (const x of xs) { for (const y of x) { if (y) return 1; else break; } } // report (inner)
}

// ---- no-useless-return (reports are on the return line)
export function ur01 (x) { foo(); return; } // report
export function ur02 (x) { if (x) { foo(); return; } } // report
export function ur03 (x) { if (x) { return; } foo(); }
export function ur04 (x) { if (x) { return; } else { foo(); } } // report
export function ur05 (x) { if (x) { foo(); } else { return; } } // report
export function ur06 (x) { if (x) return; } // report
export function ur07 (x) { try { foo(); return; } catch (e) { bar(); } } // report
export function ur08 (x) { try { foo(); return; } finally { bar(); } } // report
export function ur09 (x) { try { foo(); return; } catch (e) { bar(); } baz(); }
export function ur10 (x) { try { foo(); } catch (e) { return; } } // report
export function ur11 (x) { try { foo(); } catch (e) { return; } baz(); }
export function ur12 (x) { try { foo(); } finally { return; } }
export function ur13 (x) { for (;;) { return; } }
export function ur14 (x) { switch (x) { case 1: foo(); return; } } // report
export function ur15 (x) { switch (x) { case 1: foo(); return; default: bar(); } }
export function ur16 (x) { switch (x) { case 1: return; case 2: bar(); } }
export function ur17 (x) { switch (x) { case 1: foo(); return; case 2: return; } } // report (twice)
export function ur18 (x) { if (x) { return; } function f () {} } // report
export function ur19 (x) { if (x) { return; } let y; }
export function ur20 (x) { if (x) { return; } else if (y) { return; } } // report (twice)
export function ur21 (x) { { return; } } // report
export function ur22 (x) { lbl: { foo(); return; } } // report
export function ur23 (x) { lbl: { if (x) { return; } foo(); } }
export function ur24 (x) { if (x) { return; } ; }
export function ur25 (x) { if (x) { return; } debugger; }
export function ur26 () { return; ; }
export function ur27 () { foo(); return; return; } // report (once)
export const ur28 = () => { foo(); return; }; // report
export const ur29 = function () { foo(); return; }; // report
export class UrK { m () { foo(); return; } constructor () { return; } } // report (twice)
export function ur30 (x) { while (x) { if (a) return; foo(); } }
export function ur31 (x) { try { if (a) { return; } foo(); } catch (e) {} }
export function ur32 (x) { try { foo(); } catch (e) { if (a) { return; } } } // report
export function ur33 (x) { try { foo(); } catch (e) { return; } finally { bar(); } }
export function ur34 (x) { if (x) { foo(); return; } else { bar(); return; } } // report (twice)
export function ur35 (x) { return; function g () {} } // report
export function ur36 (x) { if (x) { lbl: return; } } // report
export function ur37 (x) { if (x) { return 1; } foo(); }
export function ur38 (x) { if (x) { return; } return 1; }
export function ur39 (x) { if (x) { return; } { foo(); } }
export function ur40 (x) { if (x) { return; } {} } // report
export function ur41 (x) { foo(() => { return; }); bar(); } // report
export function ur42 (x) { if (x) { foo(() => { return; }); return; } } // report (twice)
export function ur43 (x) { for (const a of x) { foo(() => { return; }); } } // report
export function ur44 (x) { if (x) { return; /* c */ } } // report
export function ur45 (x) { if (x) { return } } // report
export function ur46 (x) { switch (x) { case 1: if (a) { return; } break; default: foo(); } }
export function ur47 (x) { switch (x) { case 1: if (a) { return; } break; } } // report
export function ur48 (x) { switch (x) { case 1: if (a) { return; } break; } bar(); }
export function ur49 (x) { try { return; } finally { foo(); } bar(); }

// ---- more no-useless-return / no-unreachable-loop flows
export function ux01 (x) { if (x) { if (y) { return; } } } // report
export function ux02 (x) { if (x) { if (y) { return; } foo(); } }
export function ux03 (x) { if (x) { return; } else if (y) { foo(); } else { bar(); } } // report
export function ux04 (x) { switch (x) { case 1: return; default: return; } } // report (twice)
export function ux05 (x) { switch (x) { case 1: foo(); return; case 2: break; case 3: bar(); } } // report
export function ux06 (x) { switch (x) { case 1: { foo(); return; } case 2: bar(); } }
export function ux07 (x) { try { foo(); } catch (e) { bar(); return; } baz(); }
export function ux08 (x) { try { try { return; } catch (e) {} } finally { foo(); } } // report
export function ux09 (x) { try { return; } catch (e) { foo(); } finally { bar(); } } // report
export function ux10 (x) { do { foo(); } while (x); return; } // report
export function ux11 (x) { for (const a of x) { foo(); } return; } // report
export function ux12 (x) { if (x) { return; } for (const a of x) { foo(); } }
export function ux13 (x) { if (x) { return; } class C {} }
export function ux14 (x) { if (x) { return; } var z; }
export function ux15 (x) { if (x) { return; } throw new Error(); }
export function ux16 (x) { if (x) { return; } continue_not_valid: while (y) { break; } }
export function ux17 (x) { if (x) { return; } import_not_valid; }
export function ux18 (x) { if (x) { return; } } export function ux19 () { foo(); }
export async function ux20 (x) { await foo(); return; } // report
export function* ux21 (x) { yield 1; return; } // report
export const ux22 = { m () { foo(); return; }, get g () { foo(); return; } }; // report (twice)
export function ux23 (x) { if (x) { foo(); } else { if (y) { return; } } } // report
export function ux24 (x) { if (x) { return; } else { return; } foo(); }
export function ux25 (x) { label: if (x) { return; } } // report
export function ux26 (x) { switch (x) { case 1: if (y) { return; } default: foo(); } }
export function ux27 (x) { switch (x) { default: return; case 1: foo(); } }
export function ux28 (x) { if (x) { return; } switch (x) { default: } }
export function ux29 (x) { if (x) { return; } (function () {})(); }
export function ux30 (x) { for (const a of x) { for (const b of a) { if (b) { return b; } } break; } } // loop report
export function ux31 (x) { for (const a of x) { try { return a; } finally { foo(); } } } // loop report
export function ux32 (x) { for (const a of x) { try { foo(); } catch (e) { continue; } return a; } }
export function ux33 (x) { for (const a of x) { switch (a) { case 1: return 1; case 2: continue; default: return 2; } } }
export function ux34 (x) { for (const a of x) { if (a) { throw a; } else { continue; } } }
export function ux35 (x) { return x; for (const a of x) { return a; } }
export function ux36 (x) { while (x) { switch (x) { case 1: break; default: return; } } }
export function ux37 (x) { for (const a of x) { do { continue; } while (a); return a; } }
export function ux38 (x) { for (const a of x) { { { return a; } } } } // loop report
export function ux39 (x) { for (const a of x) { return () => { continue_not: for (;;) { break; } }; } } // loop reports (twice)
export function ux40 (x) { for (const a of x) { if (a) break; else return a; } } // loop report
export function ux41 (x) { for (const a of x) { try { foo(); break; } catch (e) { return; } finally { bar(); } } } // loop report
export function ux42 (x) { for (const a of x) { if (a) { continue; } else if (b) { return 1; } else { return 2; } } }
