/**
 * Casos de prueba. Cada uno es un chunk de Lua cuyo `print` debe coincidir con
 * el del Lua 5.4 oficial. Si se indica `expect`, se compara con esa salida
 * aunque no haya binario de referencia (útil en CI sin Lua instalado).
 */

const t = (name, source, extra = {}) => ({ name, source, ...extra });

export const cases = [
  // ---------------------------------------------------------------- básicos
  t("print simple", `print("hola", 1, true, nil)`),
  t("enteros y flotantes", `print(1, 1.0, -0.0, 1e10, 2^53, 3 // 2, 3 / 2)`),
  t("tostring de números", `print(tostring(7), tostring(7.0), tostring(0.1), tostring(1e300))`),
  t("aritmética entera", `print(7 + 3, 7 - 3, 7 * 3, 7 // 3, 7 % 3, -7 // 3, -7 % 3)`),
  t("división por cero entera", `print(pcall(function() return 1 // 0 end))`),
  t("división por cero flotante", `print(1/0, -1/0, 0/0 ~= 0/0)`),
  t("desbordamiento de 64 bits", `print(math.maxinteger + 1, math.mininteger - 1, math.maxinteger * 2)`),
  t("operadores bit a bit", `print(5 & 3, 5 | 3, 5 ~ 3, ~0, 1 << 3, 256 >> 4, 1 << 64, 1 << -1)`),
  t("hexadecimales", `print(0xff, 0x10, 0x1p4, 0x.8p1, 0xffffffffffffffff)`),
  t("precedencia", `print(2 + 3 * 4, 2 ^ 3 ^ 2, -2 ^ 2, not true == false)`),
  t("concatenación", `print(1 .. 2, "a" .. "b", 1.5 .. "x")`),
  t("concatenación derecha", `print("a" .. "b" .. "c" .. 1 .. 2)`),
  t("cadenas largas", `print([[línea 1
línea 2]], [==[con ]] dentro]==])`),
  t("escapes", `print("a\\tb", "\\65\\66\\67", "\\x41", "\\u{48}\\u{49}")`),
  t("escape z", `print("a\\z
      b")`),

  // ------------------------------------------------------------ control
  t("if/elseif", `local x=5 if x>10 then print("alto") elseif x>3 then print("medio") else print("bajo") end`),
  t("while con break", `local i=0 while true do i=i+1 if i>4 then break end end print(i)`),
  t("repeat", `local i=0 repeat i=i+1 until i>=3 print(i)`),
  t("for numérico", `for i=1,3 do print(i) end for i=3,1,-1 do print(i) end`),
  t("for con paso flotante", `for i=0,1,0.5 do print(i) end`),
  t("for con límite flotante", `for i=1,2.5 do print(i) end`),
  t("goto", `for i=1,3 do if i==2 then goto continue end print(i) ::continue:: end`),
  t("goto hacia atrás", `local n=0 ::top:: n=n+1 if n<3 then goto top end print(n)`),
  t("goto fuera de dos bucles", `local n = 0 for i = 1, 3 do for j = 1, 3 do n = n + 1 if n > 4 then goto fin end end end ::fin:: print(n, "fuera")`),
  t("goto a mitad de bloque", `for i = 1, 4 do local x = i * 2 if i == 3 then goto sal end x = x + 1 ::sal:: print(x) end`),
  t("goto con locales vivos", `local s = "" for i = 1, 4 do if i == 2 then goto skip end s = s .. i ::skip:: end print(s)`),
  t("goto dentro de while", `local i = 0 while i < 5 do i = i + 1 if i == 2 then goto sigue end if i == 4 then goto sigue end print(i) ::sigue:: end`),
  t("anidamiento de bucles", `for i=1,2 do for j=1,2 do if j==2 then break end print(i,j) end end`),

  // ------------------------------------------------------------ funciones
  t("funciones y valores múltiples", `local function f() return 1,2,3 end print(f()) print((f()))`),
  t("varargs", `local function f(...) return select("#", ...), ... end print(f(1,nil,3))`),
  t("select negativo", `print(select(-1, "a","b","c"))`),
  t("recursión", `local function fib(n) if n<2 then return n end return fib(n-1)+fib(n-2) end print(fib(20))`),
  t("clausuras", `local function mk(n) return function(x) return x+n end end print(mk(10)(5))`),
  t("método con dos puntos", `local t={n=2} function t:mul(x) return self.n*x end print(t:mul(21))`),
  t("método de cadena", `print(("hola"):upper(), ("HOLA"):lower(), ("x"):rep(3))`),
  t("tail-ish recursion depth", `local function down(n) if n==0 then return "fin" end return down(n-1) end print(down(50))`),

  // -------------------------------------------------------------- tablas
  t("constructores", `local t={1,2,3,x=4,["y"]=5} print(#t, t.x, t.y)`),
  t("constructor con multi", `local function f() return 1,2,3 end local t={f()} print(#t, t[3])`),
  t("tabla anidada", `local t={a={b={c=42}}} print(t.a.b.c)`),
  t("next y pairs", `local t={a=1} for k,v in pairs(t) do print(k,v) end`),
  t("ipairs", `for i,v in ipairs({"x","y"}) do print(i,v) end`),
  t("longitud con huecos", `local t={1,2,3} t[5]=5 print(#t)`),
  t("table.concat", `print(table.concat({"a","b","c"}, "-"))`),
  t("table.insert/remove", `local t={1,2,3} table.insert(t,2,9) print(table.concat(t,",")) print(table.remove(t,2)) print(table.concat(t,","))`),
  t("table.sort", `local t={3,1,2} table.sort(t) print(table.concat(t,","))`),
  t("table.sort con comparador", `local t={3,1,2} table.sort(t,function(a,b) return a>b end) print(table.concat(t,","))`),
  t("table.unpack", `print(table.unpack({1,2,3}))`),
  t("table.pack", `local p=table.pack(1,nil,3) print(p.n, p[1], p[3])`),
  t("table.move", `local a={1,2,3,4,5} table.move(a,1,3,3) print(table.concat(a,","))`),

  // ------------------------------------------------------------ metatablas
  t("__index tabla", `local base={saludo="hola"} local t=setmetatable({}, {__index=base}) print(t.saludo)`),
  t("__index función", `local t=setmetatable({}, {__index=function(_,k) return k.."!" end}) print(t.abc)`),
  t("__newindex", `local log={} local t=setmetatable({}, {__newindex=function(_,k,v) log[k]=v end}) t.x=1 print(t.x, log.x)`),
  t("__add y __eq", `local mt={__add=function(a,b) return a.v+b.v end, __eq=function(a,b) return a.v==b.v end} local a=setmetatable({v=2},mt) local b=setmetatable({v=3},mt) print(a+b, a==b)`),
  t("__lt y __le", `local mt={__lt=function(a,b) return a.v<b.v end} local a=setmetatable({v=1},mt) local b=setmetatable({v=2},mt) print(a<b, a<=b, b<a)`),
  t("__tostring", `local t=setmetatable({}, {__tostring=function() return "objeto" end}) print(tostring(t), t)`),
  t("__call", `local t=setmetatable({}, {__call=function(self,x) return x*2 end}) print(t(21))`),
  t("__concat", `local t=setmetatable({}, {__concat=function(a,b) return "unido" end}) print(t.."x")`),
  t("__len", `local t=setmetatable({}, {__len=function() return 99 end}) print(#t)`),
  t("__unm", `local t=setmetatable({}, {__unm=function() return "negado" end}) print(-t)`),
  t("rawget/rawset", `local t=setmetatable({}, {__index=function() return "mm" end}) print(t.x, rawget(t,"x"))`),

  // -------------------------------------------------------------- errores
  t("pcall captura", `print(pcall(function() error("fallo") end))`),
  t("pcall con valor", `print(pcall(function() error({code=1}) end))`, {
    // La dirección de la tabla cambia en cada ejecución: se compara la forma.
    compareError: false,
    expect: (out) => /^false\ttable: 0x[0-9a-f]+\n$/.test(out),
  }),
  t("error nivel 0", `print(pcall(function() error("x",0) end))`),
  t("xpcall", `print(xpcall(function() error("e") end, function(m) return "manejado: "..m end))`),
  t("assert", `print(pcall(function() assert(false, "no") end))`),
  t("assert con valor", `print(pcall(function() assert(nil) end))`),
  t("error en metamétodo", `print(pcall(function() return {} + 1 end))`),
  t("llamar a nil", `print(pcall(function() local x; x() end))`),
  t("índice en nil", `print(pcall(function() local t; return t.x end))`),
  t("error no capturable fuera", `error("boom")`, { expectError: true, expect: /boom/ }),

  // --------------------------------------------------------------- cadenas
  t("string.format enteros", `print(string.format("%d|%5d|%-5d|%05d|%+d|%x|%X|%o", 42, 42, 42, 42, 42, 255, 255, 8))`),
  t("string.format flotantes", `print(string.format("%.2f|%8.3f|%-8.1f|%e|%g|%G", 3.14159, 2.5, 1.25, 1234.5, 0.0001, 1e20))`),
  t("string.format %s y %q", `print(string.format("[%10s][%-10s][%.2s]", "ab", "ab", "abcdef"))`),
  t("string.format %c", `print(string.format("%c%c%c", 76, 117, 97))`),
  t("string.format %%", `print(string.format("100%%"))`),
  t("string.format %i", `print(string.format("%i", 3.0))`),
  t("string.rep con separador", `print(string.rep("ab", 3, "-"))`),
  t("string.sub", `print(string.sub("hola mundo", 1, 4), string.sub("hola", -4), string.sub("hola", 2, -2), string.sub("hola", 10))`),
  t("string.byte/char", `print(string.byte("ABC"), string.byte("ABC", 1, -1)) print(string.char(72, 105))`),
  t("string.find simple", `print(string.find("hola mundo", "mundo"))`),
  t("string.find patrón", `print(string.find("hola mundo", "(%a+)%s+(%a+)"))`),
  t("string.find plain", `print(string.find("a.b", ".", 1, true))`),
  t("string.match", `print(string.match("clave=valor", "(%w+)=(%w+)"))`),
  t("string.match ancla", `print(string.match("2023-05-01", "^(%d+)-(%d+)-(%d+)$"))`),
  t("string.gmatch", `for w in string.gmatch("uno dos tres", "%a+") do print(w) end`),
  t("string.gsub básico", `print(string.gsub("hola hola", "hola", "adios"))`),
  t("string.gsub con límite", `print(string.gsub("aaa", "a", "b", 2))`),
  t("string.gsub con función", `print(string.gsub("1 2 3", "%d", function(d) return d*2 end))`),
  t("string.gsub con tabla", `print(string.gsub("$nombre", "%$(%w+)", {nombre="Lua"}))`),
  t("string.gsub con %1", `print(string.gsub("hola mundo", "(%w+) (%w+)", "%2 %1"))`),
  t("string.gsub %0", `print(string.gsub("abc", "b", "[%0]"))`),
  t("patrón clases", `print(string.match("a1 B2", "%a"), string.match("a1", "%d"), string.match("  x", "%s"))`),
  t("patrón conjunto", `print(string.match("abc123", "[%d]+"), string.match("abc", "[^%d]+"))`),
  t("patrón cuantificadores", `print(string.match("aaa", "a-"), string.match("aaa", "a+"), string.match("color", "colou?r"))`),
  t("patrón %b", `print(string.match("(a(b)c)d", "%b()"))`),
  t("patrón %f", `print(string.gsub("hello world", "%f[%a]%a+", "X"))`),
  t("patrón retroceso", `print(string.match("abcabc", "(abc)%1"))`),
  t("patrón captura de posición", `print(string.find("hola", "()la"))`),
  t("string.len", `print(string.len("hola"), #"hola")`),
  t("string.reverse", `print(string.reverse("hola"))`),
  t("string.format %s con tabla", `local t=setmetatable({}, {__tostring=function() return "T" end}) print(string.format("%s", t))`),

  // ------------------------------------------------------------------ math
  t("math básicas", `print(math.floor(3.7), math.ceil(3.2), math.abs(-5), math.max(1,9,3), math.min(1,9,3))`),
  t("math.floor de entero", `print(math.floor(5), math.type(math.floor(5.0)))`),
  t("math fmod y modf", `print(math.fmod(7,3), math.modf(3.7))`),
  t("math tipo", `print(math.type(1), math.type(1.0), math.type("x"))`),
  t("math tointeger", `print(math.tointeger(3.0), math.tointeger(3.5), math.tointeger("8"))`),
  t("math sqrt/log/exp", `print(math.sqrt(16), math.log(1), math.log(8,2), math.exp(0))`),
  t("math trigonometría", `print(string.format("%.6f", math.pi), string.format("%.4f", math.sin(0)), string.format("%.4f", math.cos(0)))`),
  t("math ult", `print(math.ult(1,2), math.ult(-1,1))`),
  t("math maxinteger", `print(math.maxinteger, math.mininteger, math.type(math.maxinteger))`),

  // -------------------------------------------------------------- corrutinas
  t("corrutina básica", `local co=coroutine.create(function(a) local b=coroutine.yield(a+1) return b*2 end) print(coroutine.resume(co,1)) print(coroutine.resume(co,10)) print(coroutine.status(co))`),
  t("corrutina yield múltiple", `local co=coroutine.create(function() coroutine.yield(1,2) return 3 end) print(coroutine.resume(co)) print(coroutine.resume(co))`),
  t("coroutine.wrap", `local f=coroutine.wrap(function() for i=1,3 do coroutine.yield(i) end end) print(f(), f(), f())`),
  t("coroutine.wrap error", `local f=coroutine.wrap(function() error("dentro") end) print(pcall(f))`),
  t("resume de muerta", `local co=coroutine.create(function() end) coroutine.resume(co) print(coroutine.resume(co))`),
  t("status", `local co=coroutine.create(function() end) print(coroutine.status(co)) coroutine.resume(co) print(coroutine.status(co))`),
  t("yield dentro de pcall", `local co=coroutine.create(function() pcall(function() coroutine.yield("desde pcall") end) return "fin" end) print(coroutine.resume(co)) print(coroutine.resume(co))`),

  // -------------------------------------------------------------- miscelánea
  t("tonumber", `print(tonumber("42"), tonumber("3.14"), tonumber("0x10"), tonumber(" 12 "), tonumber("x"), tonumber(""))`),
  t("enteros fuera de rango", `print(18446744073709551615, -9223372036854775808, 0xffffffffffffffff, math.tointeger("18446744073709551615"), math.tointeger(-9223372036854775808))`),
  t("los bordes de math.tointeger", `print(math.tointeger(-2^63), math.tointeger(2^63), math.tointeger(2^63-1), math.tointeger(2.5), math.tointeger("0x8000000000000000"))`),
  t("tonumber con base", `print(tonumber("ff", 16), tonumber("101", 2), tonumber("z", 36))`),
  t("tipo", `print(type(nil), type(true), type(1), type("s"), type({}), type(print))`),
  t("rawequal", `local t={} print(rawequal(t,t), rawequal({},{}), rawequal(1,1.0))`),
  t("rawlen", `print(rawlen("abc"), rawlen({1,2}))`),
  t("os.time y os.date", `local t=os.time({year=2020,month=1,day=1,hour=0}) print(t, os.date("!%Y-%m-%d", t))`),
  t("os.clock y difftime", `print(type(os.clock()), os.difftime(10,4))`),
  t("utf8.len", `print(utf8.len("hola"), utf8.len("ñandú"))`),
  t("utf8.char/codepoint", `print(utf8.char(241), utf8.codepoint("ñ"))`),
  t("utf8.codes", `for p,c in utf8.codes("añb") do print(p,c) end`),
  t("load", `local f=load("return 6*7") print(f())`),
  t("load error de sintaxis", `local f,e=load("return +") print(f, type(e))`),
  t("setmetatable/getmetatable", `local m={} local t=setmetatable({},m) print(getmetatable(t)==m)`),
  t("metatabla protegida", `local t=setmetatable({}, {__metatable="protegida"}) print(getmetatable(t)) print(pcall(setmetatable, t, {}))`),
  t("constante <const>", `local x <const> = 5 print(x)`),
  t("close atributo", `do local x <close> = setmetatable({}, {__close=function() print("cerrado") end}) end`),
  t("next sobre tabla vacía", `print(next({}))`),
  // Regresión: al rellenar el hueco de la parte array (t[1] después de t[3])
  // la clave 3 quedaba duplicada en el hash y `pairs` no terminaba nunca. Con
  // la tabla ya contigua el borde de # está definido y el recuento de pairs
  // no depende del orden de iteración.
  t("pairs tras rellenar hueco", `local t={} t[3]="c" t[1]="a" t[2]="b" local n=0 for k in pairs(t) do n=n+1 end print(n, #t)`),
  t("string con ceros", `local s="a\\0b" print(#s, string.byte(s,2))`),

  // ------------------------------------------------------------ el propio sitio
  t("sitio: render sin script", `local I = nil`, { skip: true }),

  // ------------------------------------------- tonumber no se equivoca
  /*
    `tonumber` era de las que protestan: con `nil` daba un error de argumento
    cuando Lua devuelve nil sin más. Se descubrió usando `store` de verdad en
    `client/teclas.lua`, que lee una clave que a veces no existe.
  */
  t("tonumber flojo", `print(tonumber(nil), tonumber(true), tonumber({}), tonumber(print), tonumber("abc"), tonumber("  "))`, { compareError: false }),
  t("enteros fuera de rango", `print(18446744073709551615, -9223372036854775808, 0xffffffffffffffff, math.tointeger("18446744073709551615"), math.tointeger(-9223372036854775808))`),
  t("los bordes de math.tointeger", `print(math.tointeger(-2^63), math.tointeger(2^63), math.tointeger(2^63-1), math.tointeger(2.5), math.tointeger("0x8000000000000000"))`),
  t("tonumber con base", `print(tonumber("FF",16), tonumber("-1010",2), tonumber("  1010 ",2), tonumber("zz",36), tonumber("1.5",10), tonumber("007"))`),
  t("tonumber numérico", `print(tonumber(4), tonumber(" 12 "), tonumber("1e3"), tonumber("0x10"), tonumber("-8"), tonumber("+8"), tonumber("18446744073709551615"), tonumber("-9223372036854775808"))`),
  t("tonumber con base fuera de rango", `print(pcall(tonumber, "1", 1), pcall(tonumber, "1", 37))`, { compareError: false }),
  t("tonumber con base y sin cadena", `print(pcall(tonumber, 4, 10))`, { compareError: false }),

  // El salto que entra en el ámbito de un local no lo acepta ni Lua: lo que
  // hace el traductor es negarse con la línea, no emitir un bloque JS que
  // escondería el local. Va marcado `skip` porque la referencia ni compila.
  t("goto que cruza un local (rechazo esperado)", `for i=1,3 do if i==2 then goto sal end local y = i ::sal:: print(y) end`, { skip: true }),

  // ------------------------------------------- sólo el traductor a JavaScript
  /*
    Estos casos van marcados con `skip`, así que `test-lua.mjs` los ignora: el
    walk-AST no llega a esas profundidades porque la pila de generadores de JS
    se agota sobre ~340 niveles. El código traducido usa la pila nativa del
    motor y sí llega, que es una de las razones para traducer.
  */
  t("recursión honda (compilado)", `local function f(k) if k==0 then return 0 end return 1+f(k-1) end print(f(1200))`, { skip: true }),
  t("bucle de tres millones (compilado)", `local s = 0 for i = 1, 3000000 do s = s + i end print(s)`, { skip: true }),
  t("<const> se lee (compilado)", `local x <const> = 1 print(x + 1, x * 2)`, { skip: true }),
  // Escribir un <const> es error de *compilación* en Lua 5.4, así que la
  // referencia ni llega a correr: se compara con lo que debe decir el código
  // traducido, que lo comprueba al ejecutar la sentencia.
  t("<const> no se escribe (compilado)", `local x <const> = 1 print(pcall(function() x = 2 end))`, {
    skip: true,
    expectJs: /false\s+\S*:1: attempt to modify a const variable 'x'/,
  }),
  t("repeat desugurado (compilado)", `local i = 0 repeat local j = i i = i + 1 until j >= 3 print(i, j)`, { skip: true }),
  t("cadenas como tabla (compilado)", `local t = {} for i = 1, 200 do t[i] = string.rep("a", 3) end print(#t, #t[200])`, { skip: true }),
  t("mutuos (compilado)", `local par, impar function par(n) if n == 0 then return true end return impar(n-1) end function impar(n) if n == 0 then return false end return par(n-1) end print(par(501), impar(501))`, { skip: true }),
  t("tabla con metamétodo __index (compilado)", `local base = {x=1} local t = setmetatable({}, {__index=base}) print(t.x, t.y)`, { skip: true }),
  t("pila propia de Lua (compilado)", `local t = {} for i = 1, 4000 do t[i] = i end local s = 0 for _, v in ipairs(t) do s = s + v end print(s)`, { skip: true }),
];

export default cases;
