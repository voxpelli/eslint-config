for (const String of xs) { String = 1 }
for (let Map in o) { Map = 2 }
for (Set of xs) { Set = 3 }
function f () { for (var WeakMap of xs) {} WeakMap = 4 }
for (const { Symbol } of xs) { Symbol = 5 }
for (const Number of xs) { new Number(6) }
for (const Function of xs) { Function('a') }
