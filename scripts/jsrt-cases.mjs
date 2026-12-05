/**
 * Casos de `scripts/test-jsrt.mjs`: cada uno lleva el JavaScript que ejecuta
 * Node y el Lua que emitiría `src/jsToLua.ts` sobre el prelude `lua/jsrt.lua`.
 * El Lua usa `console.log` (el global que define el prelude), que es justamente
 * por donde sale el texto en la página traducida.
 *
 * Dos reglas al escribir el Lua de un caso, ambas por `src/interp.ts`:
 *
 *   · Las cadenas **no** se manejan con sintaxis de dos puntos: el intérprete no
 *     le pone metatabla a una cadena, así que `"abc":upper()` arranca en el
 *     binario y falla en interp (desacuerdo de motor). Va `J.met(s, "metodo")`
 *     `(s, ...)`, que es justo lo que emite el traductor. Con tablas (arreglos,
 *     mapas, instancias) los dos puntos sí valen en los dos motores.
 *   · Los campos van entre comillas de acento, así que dentro no pueden aparecer
 *     comillas de acento ni `${`: los comentarios de un caso las escriben con
 *     «» o las omiten.
 *
 * Un caso marcado `limite` documenta una divergencia admitida; si deja de
 * morderte la suite lo avisa como `pass-limite-superado` (así se descubrió que
 * `Object.freeze` ya no era límite). No hay casos `pendiente`.
 */

export const cases = [
  // ============================================================ verdad
  {
    nombre: "J.t: cero, -0, nan, vacío, false, null, undefined",
    js: `console.log([0,-0,NaN,"",false,null,undefined].map(x=>!x?1:0).join(" "))`,
    lua: `console.log(table.concat({J.t(0) and "0" or "1", J.t(-0.0) and "0" or "1",
      J.t(0.0/0.0) and "0" or "1", J.t("") and "0" or "1", J.t(false) and "0" or "1",
      J.t(J.NULO) and "0" or "1", J.t(nil) and "0" or "1"}, " "))`,
  },
  {
    nombre: "J.t: arreglo vacío, objeto, función, «0», espacio",
    js: `console.log([[],{},() => 0,"0"," ",[null],"a"].map(x=>x?1:0).join(" "))`,
    lua: `local r = {}
          for _, v in ipairs({J.arr(), J.obj(), function() return 0 end, "0", " ", J.arr(J.NULO), "a"}) do
            r[#r+1] = J.t(v) and "1" or "0"
          end
          console.log(table.concat(r, " "))`,
  },

  // ============================================================ typeof
  {
    nombre: "typeof de todo",
    js: `console.log([undefined,true,1,"a",()=>{},[],{},new Map(),new Set(),null,0/0,10n===10n].map(x=>typeof x).join(","))`,
    lua: `local r = {}
          for _, v in ipairs({true, 1, "a", function() end, J.arr(), J.obj(), J.map(), J.set()}) do
            r[#r+1] = J.tipoDe(v)
          end
          console.log("undefined," .. table.concat(r, ",") .. "," .. J.tipoDe(J.NULO) .. "," ..
            J.tipoDe(0.0/0.0) .. "," .. J.tipoDe(1 == 1))`,
  },
  {
    nombre: "typeof null",
    js: `console.log(typeof null, typeof undefined, typeof 0)`,
    lua: `console.log(J.tipoDe(J.NULO), J.tipoDe(nil), J.tipoDe(0))`,
    limite: "null sólo es «object» si el traductor emite J.NULO; con nil da undefined",
  },

  // ============================================================ ToNumber
  {
    nombre: 'Number("") y espacios',
    js: `console.log(Number(""), Number("   42  \\n"), Number("5.0"), Number("+7"), Number("-.5"))`,
    lua: `console.log(J.num(""), J.num("   42  \\n"), J.num("5.0"), J.num("+7"), J.num("-.5"))`,
  },
  {
    nombre: "Number de basura",
    js: `console.log(Number("abc"), Number("1.2.3"), Number("1e"), Number(" 0x10 "), Number("0b101"), Number("0o17"), Number("Infinity"), Number("10n"))`,
    lua: `console.log(J.num("abc"), J.num("1.2.3"), J.num("1e"), J.num(" 0x10 "), J.num("0b101"),
      J.num("0o17"), J.num("Infinity"), J.num("10n"))`,
  },
  {
    nombre: "Number de tabla y arreglo",
    js: `console.log(Number([]), Number([5]), Number([1,2]), Number(["a"]), Number({}), Number(function(){}))`,
    lua: `console.log(J.num(J.arr()), J.num(J.arr(5)), J.num(J.arr(1,2)), J.num(J.arr("a")),
      J.num(J.obj()), J.num(function() end))`,
  },
  {
    nombre: "Number(undefined) y Number(null)",
    js: `console.log(Number(undefined), Number(null), Number(true), Number(false))`,
    lua: `console.log(J.num(nil), J.num(J.NULO), J.num(true), J.num(false))`,
    limite: "mapeado null a nil, Number(null) sale NaN en vez de 0",
  },

  // ============================================================ ToString
  {
    nombre: "String de números: 1e21, 1e-7, 1e20",
    js: `console.log(String(1e21), String(1e-7), String(1e20), String(1.5e-7), String(1/3), String(2**53), String(2**53+2), String(1e-6))`,
    lua: `console.log(J.str(1e21), J.str(1e-7), J.str(1e20), J.str(1.5e-7), J.str(1/3),
      J.str(J.pow(2,53)), J.str(J.pow(2,53)+2), J.str(1e-6))`,
  },
  {
    nombre: "String de arreglos anidados",
    js: `console.log(String([1,[2,3],""]), String([null,undefined,1]), String([]), String([[]]))`,
    lua: `console.log(J.str(J.arr(1, J.arr(2,3), "")), J.str(J.arr(J.NULO, nil, 1)),
      J.str(J.arr()), J.str(J.arr(J.arr())))`,
  },
  {
    nombre: "String de tabla, Map, Set y booleanos",
    js: `console.log(String({}), String(true), String(false), String(new Map()), String(new Set()))`,
    lua: `console.log(J.str(J.obj()), J.str(true), J.str(false), J.str(J.map()), J.str(J.set()))`,
  },
  {
    nombre: "String(función)",
    js: `console.log(String(function f(){}))`,
    lua: `console.log(J.str(function() end))`,
    limite: "JS devuelve la fuente de la función; el prelude devuelve «function»",
  },
  {
    nombre: "cero negativo y nan como texto",
    js: `console.log(String(-0), String(0/0), String(1/0), String(-1/0))`,
    lua: `console.log(J.str(-0.0), J.str(0.0/0.0), J.str(1/0.0), J.str(-1/0.0))`,
  },

  // ============================================================ igualdad
  {
    nombre: "== con coerciones",
    js: `console.log(["5"==5, true==1, null==undefined, NaN==NaN, []==false, ""==0, [1]==1, {}=={}, 0==-0, "a"=="a"].map(x=>x?1:0).join(" "))`,
    lua: `local r = {}
          for _, b in ipairs({J.eq("5",5), J.eq(true,1), J.eq(J.NULO,nil), J.eq(0.0/0.0,0.0/0.0),
            J.eq(J.arr(),false), J.eq("",0), J.eq(J.arr(1),1), J.eq(J.obj(),J.obj()), J.eq(0,-0.0),
            J.eq("a","a")}) do r[#r+1] = b and "1" or "0" end
          console.log(table.concat(r, " "))`,
  },
  {
    nombre: "== entre arreglos por identidad",
    js: `const a=[1];console.log(a==a, a==[1], []==[])`,
    lua: `local a = J.arr(1)
          console.log(J.eq(a,a), J.eq(a, J.arr(1)), J.eq(J.arr(), J.arr()))`,
  },
  {
    nombre: "=== estricto con -0 y nan",
    js: `console.log(NaN===NaN, 0===-0, "5"===5, []===[], null===undefined)`,
    lua: `console.log(J.strictEq(0.0/0.0, 0.0/0.0), J.strictEq(0, -0.0), J.strictEq("5", 5),
      J.strictEq(J.arr(), J.arr()), J.strictEq(J.NULO, nil))`,
    limite: "null===undefined es false en JS; con nil en el modelo no se distinguen",
  },

  // ============================================================ aritmética
  {
    nombre: "0.1 + 0.2",
    js: `console.log(0.1+0.2, 0.1+0.2===0.3)`,
    lua: `console.log(J.add(0.1, 0.2), J.eq(J.add(0.1,0.2), 0.3))`,
  },
  {
    nombre: "+ concatenación mixta",
    js: `console.log("5"+3, 3+"5", []+1, [1,2]+3, {}+1, "a"+{}, true+1, null+1)`,
    lua: `console.log(J.add("5",3), J.add(3,"5"), J.add(J.arr(),1), J.add(J.arr(1,2),3),
      J.add(J.obj(),1), J.add("a",J.obj()), J.add(true,1), J.add(J.NULO,1))`,
  },
  {
    nombre: "+ con undefined",
    js: `console.log(undefined+1, undefined+undefined)`,
    lua: `console.log(J.add(nil,1), J.add(nil,nil))`,
    limite: "null/undefined comparten nil: JS daría NaN en ambos (el prelude también, pero `null+1` sale NaN en vez de 1 si se usa nil)",
  },
  {
    nombre: "signo de cero en multiplicación",
    js: `console.log(1/(0*-1), 1/(-0*5), 1/(0*5), -0*-0, 0*-1)`,
    lua: `console.log(J.div(1, J.mul(0,-1)), J.div(1, J.mul(-0.0,5)), J.div(1, J.mul(0,5)),
      J.mul(-0.0,-0.0), J.mul(0,-1))`,
  },
  {
    nombre: "división: 6/3 es 2",
    js: `console.log(6/3, 7/2, -7/2, 1/0, -1/0, 0/0, 1e308*10, 0/5, -0/5)`,
    lua: `console.log(J.div(6,3), J.div(7,2), J.div(-7,2), J.div(1,0), J.div(-1,0), J.div(0,0),
      J.mul(1e308,10), J.div(0,5), J.div(-0.0,5))`,
  },
  {
    nombre: "% con signo del dividendo",
    js: `console.log(7%2, -7%2, 7%-2, -7%-2, 7.5%2, -7.5%2, 5%0, 0%-5, -0%5, 1e300%7)`,
    lua: `console.log(J.mod(7,2), J.mod(-7,2), J.mod(7,-2), J.mod(-7,-2), J.mod(7.5,2),
      J.mod(-7.5,2), J.mod(5,0), J.mod(0,-5), J.mod(-0.0,5), J.mod(1e300,7))`,
  },
  {
    nombre: '"5"*"3" y "5"-"3"',
    js: `console.log("5"*"3", "5"-"3", "5"*3, "a"*1, true*1)`,
    lua: `console.log(J.mul("5","3"), J.sub("5","3"), J.mul("5",3), J.mul("a",1), J.mul(true,1))`,
  },
  {
    nombre: "** con enteros y bordes",
    js: `console.log(2**10, 2**53, 2**0, 2**-1, (-2)**3, (-2)**2, (-8)**(1/3), 0**-1, 1**Infinity, Infinity**0, (-0)**1, (-0)**-1, 3**0.5, 10**2)`,
    lua: `console.log(J.pow(2,10), J.pow(2,53), J.pow(2,0), J.pow(2,-1), J.pow(-2,3), J.pow(-2,2),
      J.pow(-8,1/3), J.pow(0,-1), J.pow(1,math.huge), J.pow(math.huge,0), J.pow(-0.0,1),
      J.pow(-0.0,-1), J.pow(3,0.5), J.pow(10,2))`,
  },
  {
    nombre: "unarios: -x, +x, ~x",
    js: `console.log(-"3", +"  8 ", +true, +[], +[1,2], ~3, ~-1, ~0.5, ~"2", -(-0), -NaN)`,
    lua: `console.log(J.neg("3"), J.num("  8 "), J.num(true), J.num(J.arr()), J.num(J.arr(1,2)),
      J.bnot(3), J.bnot(-1), J.bnot(0.5), J.bnot("2"), J.neg(-0.0), J.neg(0.0/0.0))`,
  },
  {
    nombre: "J.nsum para ++ y --",
    js: `let i=5; i++; console.log(i); let j=5; console.log((j++)+" "+j); let k=5; console.log((++k)+" "+k)`,
    lua: `local i = 5 i = i + J.nsum(1) console.log(i)
          local j = 5 local antes = j j = j + J.nsum(1) console.log(antes, j)
          local k = 5 k = k + J.nsum(1) console.log(k, k)`,
  },
  {
    nombre: "enteros grandes: 2**53 y amigos",
    js: `console.log(2**53+1, 2**53-1, 2**31, 2**32, Number.MAX_SAFE_INTEGER, 9007199254740993)`,
    lua: `console.log(J.add(J.pow(2,53),1), J.sub(J.pow(2,53),1), J.pow(2,31), J.pow(2,32),
      J.Number.MAX_SAFE_INTEGER, J.num(9007199254740993))`,
  },

  // ============================================================ bit a bit
  {
    nombre: "bit a bit con coerción",
    js: `console.log(6&3, 6|3, 6^3, ~6, 1<<3, 1<<31, 1<<32, -1>>1, -1>>>1, 4294967295|0, 5.9&3, NaN|1, Infinity|0, 2**32+7 & 255)`,
    lua: `console.log(J.band(6,3), J.bor(6,3), J.bxor(6,3), J.bnot(6), J.shl(1,3), J.shl(1,31),
      J.shl(1,32), J.shr(-1,1), J.shr32(-1,1), J.bor(4294967295,0), J.band(5.9,3),
      J.bor(0.0/0.0,1), J.bor(math.huge,0), J.band(J.add(J.pow(2,32),7), 255))`,
  },
  {
    nombre: "desplazamientos con conteo grande",
    js: `console.log(1<<33, 1<<35, 255>>>33, -1>>>0, (2**53+1)|0, 1.5<<1, "0x10"&255, -2>>>30)`,
    lua: `console.log(J.shl(1,33), J.shl(1,35), J.shr32(255,33), J.shr32(-1,0),
      J.bor(J.add(J.pow(2,53),1), 0), J.shl(1.5,1), J.band("0x10",255), J.shr32(-2,30))`,
  },

  // ============================================================ relacionales
  {
    nombre: "relacionales raros",
    js: `console.log("abc"<"b", "a"<"A", []<"a", [2]<[10], NaN<1, NaN>1, NaN<=NaN, null<1, true<2, "5">5)`,
    lua: `console.log(J.menor("abc","b"), J.menor("a","A"), J.menor(J.arr(),"a"),
      J.menor(J.arr(2),J.arr(10)), J.menor(0.0/0.0,1), J.mayor(0.0/0.0,1),
      J.menorIg(0.0/0.0,0.0/0.0), J.menor(J.NULO,1), J.menor(true,2), J.mayor("5",5))`,
  },
  {
    nombre: "menorIg y mayorIg",
    js: `console.log(1<=1, 1<=0, NaN<=NaN, NaN>=NaN, "b">="a", [1]>=1, 0>=-0, "a"<=1, -1<0)`,
    lua: `console.log(J.menorIg(1,1), J.menorIg(1,0), J.menorIg(0.0/0.0,0.0/0.0),
      J.mayorIg(0.0/0.0,0.0/0.0), J.mayorIg("b","a"), J.mayorIg(J.arr(1),1),
      J.mayorIg(0,-0.0), J.menorIg("a",1), J.menor(-1,0))`,
  },

  // ============================================================ cadenas
  {
    nombre: "longitudes UTF-8 y #s",
    js: `console.log("áé".length, "日本語".length, "héllo".length, "".length)`,
    lua: `console.log(J.prop("áé","length"), J.prop("日本語","length"), J.prop("héllo","length"),
      J.prop("","length"))`,
  },
  {
    nombre: "charAt y charCodeAt con UTF-8",
    js: `console.log("日本語".charAt(1), "日本語".charCodeAt(0), "áé".charAt(2), "abc".charAt(9)==="")`,
    lua: `console.log((J.met("日本語", "charAt"))("日本語", 1), (J.met("日本語", "charCodeAt"))("日本語", 0),
      (J.met("áé", "charAt"))("áé", 2), J.eq((J.met("abc", "charAt"))("abc", 9), ""))`,
  },
  {
    nombre: "codePointAt y at(-1)",
    js: `console.log("áé".codePointAt(1), "abc".at(-1), "日本語".at(-2), "abc".at(9))`,
    lua: `console.log((J.met("áé", "codePointAt"))("áé", 1), (J.met("abc", "at"))("abc", -1),
      (J.met("日本語", "at"))("日本語", -2), (J.met("abc", "at"))("abc", 9))`,
  },
  {
    nombre: "índice de cadena con corchetes",
    js: `console.log("abc"[1], "日本語"[0], "abc"[9], "abc"["1"])`,
    lua: `console.log(J.at("abc",1), J.at("日本語",0), J.at("abc",9), J.at("abc","1"))`,
  },
  {
    nombre: "indexOf / lastIndexOf / includes",
    js: `console.log("abcabc".indexOf("ca"), "abcabc".indexOf("z"), "".indexOf(""), "aáa".indexOf("á"), "abc".indexOf("b",2), "abcabc".lastIndexOf("b",1), "abc".includes("bc"))`,
    lua: `console.log((J.met("abcabc", "indexOf"))("abcabc", "ca"), (J.met("abcabc", "indexOf"))("abcabc", "z"),
      (J.met("", "indexOf"))("", ""), (J.met("aáa", "indexOf"))("aáa", "á"),
      (J.met("abc", "indexOf"))("abc", "b", 2), (J.met("abcabc", "lastIndexOf"))("abcabc", "b", 1),
      (J.met("abc", "includes"))("abc", "bc"))`,
  },
  {
    nombre: "startsWith / endsWith",
    js: `console.log("héllo".startsWith("él",1), "héllo".endsWith("lo"), "héllo".endsWith("l",4), "".startsWith(""))`,
    lua: `console.log((J.met("héllo", "startsWith"))("héllo", "él", 1), (J.met("héllo", "endsWith"))("héllo", "lo"),
      (J.met("héllo", "endsWith"))("héllo", "l", 4), (J.met("", "startsWith"))("", ""))`,
  },
  {
    nombre: "slice, substring y substr",
    js: `console.log("日本語".slice(1), "日本語".slice(-2), "abc".slice(1,-1), "abc".substring(3,1), "abc".substring(-2,1), "abc".substr(1,2), "abc".substr(-2), "abc".slice(NaN), "abc".slice(2,1))`,
    lua: `console.log((J.met("日本語", "slice"))("日本語", 1), (J.met("日本語", "slice"))("日本語", -2),
      (J.met("abc", "slice"))("abc", 1, -1), (J.met("abc", "substring"))("abc", 3, 1),
      (J.met("abc", "substring"))("abc", -2, 1), (J.met("abc", "substr"))("abc", 1, 2),
      (J.met("abc", "substr"))("abc", -2), (J.met("abc", "slice"))("abc", 0.0/0.0),
      (J.met("abc", "slice"))("abc", 2, 1))`,
  },
  {
    nombre: "split con cadena, vacío, sin separador y con límite",
    js: `console.log(JSON.stringify("a,b,c".split(",")), JSON.stringify("hél".split("")), JSON.stringify("a,b".split(undefined)), JSON.stringify("a,b,c".split(",",2)), JSON.stringify("".split("")), JSON.stringify("a-_-b".split("-_")))`,
    lua: `console.log(J.JSON.stringify((J.met("a,b,c", "split"))("a,b,c", ",")),
      J.JSON.stringify((J.met("hél", "split"))("hél", "")),
      J.JSON.stringify((J.met("a,b", "split"))("a,b", nil)),
      J.JSON.stringify((J.met("a,b,c", "split"))("a,b,c", ",", 2)),
      J.JSON.stringify((J.met("", "split"))("", "")),
      J.JSON.stringify((J.met("a-_-b", "split"))("a-_-b", "-_")))`,
  },
  {
    nombre: "toUpperCase / toLowerCase",
    js: `console.log("áé".toUpperCase(), "ÀÎ".toLowerCase(), "Hello World".toUpperCase(), "×ß".toUpperCase())`,
    lua: `console.log((J.met("áé", "toUpperCase"))("áé"), (J.met("ÀÎ", "toLowerCase"))("ÀÎ"),
      (J.met("Hello World", "toUpperCase"))("Hello World"), (J.met("×ß", "toUpperCase"))("×ß"))`,
  },
  {
    nombre: "trim, trimStart, trimEnd",
    js: `const v = ["  x\\t", "\\n y ", "z\\r\\f"];console.log(JSON.stringify(v.map(s=>s.trim())), JSON.stringify(" abc ".trimStart()), JSON.stringify(" abc ".trimEnd()))`,
    lua: `local v = J.arr("  x\\t", "\\n y ", "z\\r\\f")
          local r = J.arr()
          for _, s in J.it(v) do r:push((J.met(s, "trim"))(s)) end
          console.log(J.JSON.stringify(r), J.JSON.stringify((J.met(" abc ", "trimStart"))(" abc ")),
            J.JSON.stringify((J.met(" abc ", "trimEnd"))(" abc ")))`,
  },
  {
    nombre: "padStart y padEnd con UTF-8",
    js: `console.log("á".padStart(4,"-"), "b".padEnd(5,"xy"), "ab".padStart(1,"z"), "日".padStart(3,"é"), "x".padStart(3) === "  x")`,
    lua: `console.log((J.met("á", "padStart"))("á", 4, "-"), (J.met("b", "padEnd"))("b", 5, "xy"),
      (J.met("ab", "padStart"))("ab", 1, "z"), (J.met("日", "padStart"))("日", 3, "é"),
      J.eq((J.met("x", "padStart"))("x", 3), "  x"))`,
  },
  {
    nombre: "repeat y concat",
    js: `console.log("ab".repeat(3), "a".repeat(0), "ì".repeat(2), "a".concat("b","c"), "日本".repeat(2).length)`,
    lua: `console.log((J.met("ab", "repeat"))("ab", 3), (J.met("a", "repeat"))("a", 0),
      (J.met("ì", "repeat"))("ì", 2), (J.met("a", "concat"))("a", "b", "c"),
      J.prop((J.met("日本", "repeat"))("日本", 2), "length"))`,
  },
  {
    nombre: "replace con los símbolos de reemplazo de JavaScript",
    js: 'console.log("abcabc".replace("b","[$&]"), "aaa".replace("a","[$`]"), "ab".replace("a","[$\']"), "a-b".replace("-","$$"), "abc".replace("z","x"), "aaa".replaceAll("a","b"), "áé".replace("é","E"))',
    lua: `local m = J.met
          console.log(m("abcabc","replace")("abcabc","b","[$&]"),
            m("aaa","replace")("aaa","a","[$\`]"),
            m("ab","replace")("ab","a","[$']"),
            m("a-b","replace")("a-b","-","$$"),
            m("abc","replace")("abc","z","x"),
            m("aaa","replaceAll")("aaa","a","b"),
            m("áé","replace")("áé","é","E"))`,
  },
  {
    nombre: "replace con función",
    js: `console.log("a1b2".replace("b", (m, off, s) => m + off + s.length))`,
    lua: `console.log((J.met("a1b2", "replace"))("a1b2", "b", function(m, off, s)
      return J.add(J.add(m, off), J.prop(s, "length")) end))`,
  },
  {
    nombre: "replace con patrón: lanza claro",
    js: `try { "abc".replace(/b/, "X") } catch (e) { console.log("n/a") }
console.log("abc".replace(["b"],"X"), "aXc".replace({},"X"), "abc".replace(undefined,"X"), "abc".replace(["q"],"X"),
  "a-b-c".split(["-"]), "aXb".split({}), "abc".split(undefined), "a-b-c".split(["-"], 1))`,
    lua: `assert(not pcall(function() return (J.met("abc", "replace"))("abc", J.regexp("b"), "X") end))
assert(not pcall(function() return (J.met("abc", "split"))("abc", J.regexp("b")) end))
assert(J.esRegExp(J.regexp("b")) and not J.esRegExp(J.arr("b"))
  and not J.esRegExp(J.obj()) and not J.esRegExp("b"))
console.log((J.met("abc", "replace"))("abc", J.arr("b"), "X"),
  (J.met("aXc", "replace"))("aXc", J.obj(), "X"),
  (J.met("abc", "replace"))("abc", nil, "X"),
  (J.met("abc", "replace"))("abc", J.arr("q"), "X"),
  (J.met("a-b-c", "split"))("a-b-c", J.arr("-")),
  (J.met("aXb", "split"))("aXb", J.obj()),
  (J.met("abc", "split"))("abc", nil),
  (J.met("a-b-c", "split"))("a-b-c", J.arr("-"), 1))`,
  },
  {
    nombre: "plantilla de cadena con escapes",
    js: 'const n=3;console.log("hola\\n"+n+"\\t"+(n+1))',
    lua: `local n = 3
          console.log("hola\\n" .. J.str(n) .. "\\t" .. J.str(J.add(n,1)))`,
  },
  {
    nombre: "String.fromCharCode y fromCodePoint",
    js: `console.log(String.fromCharCode(65,97), String.fromCodePoint(0x4E2D, 0xE9))`,
    lua: `console.log(J.String.fromCharCode(65,97), J.String.fromCodePoint(0x4E2D, 0xE9))`,
  },
  {
    // El Lua generado NO lleva `"use strict"`, así que corre en modo suelto, y
    // ahí escribir en una cadena es un no-op silencioso (Node con un `.js`
    // CommonJS). En modo estricto sería un TypeError: eso es el límite de abajo.
    nombre: "escribir en una cadena en modo suelto no lanza",
    js: `let s = "abc"; s[0] = "z"; s.x = 1; console.log(s, s.x)`,
    lua: `J.escribe("abc", 0, "z"); J.escribe("abc", "x", 1); console.log("abc", J.escribe("abc", "x", 1))`,
  },
  {
    nombre: "escribir en una cadena con use strict lanza",
    js: `"use strict"; try{"abc"[0]="z"}catch(e){console.log(e.constructor.name)}`,
    lua: `local ok, e = pcall(function() return J.escribe("abc", 0, "z") end)
          if not ok then console.log(J.errorAJS(e).name) else console.log("sin error") end`,
    limite: "el traductor emite modo suelto: escribir en una cadena no lanza",
  },
  {
    nombre: "length de Number y toString",
    js: `console.log((255).toString(16), (10).toString(2), (0).toString(16), (1/3).toString(), String(1e21))`,
    lua: `console.log(J.met(255,"toString")(255, 16), J.met(10,"toString")(10, 2),
      J.met(0,"toString")(0, 16), J.met(1/3,"toString")(1/3), J.str(1e21))`,
  },
  {
    nombre: "normalize sólo ASCII",
    js: `console.log("abc".normalize("NFC"))`,
    lua: `console.log((J.met("abc", "normalize"))("abc", "NFC"))`,
    limite: "normalize no tiene tablas Unicode: lanza para cadenas no ASCII",
  },

  // ============================================================ propiedades
  {
    nombre: "J.prop de nil da el mensaje de JavaScript",
    js: `try{undefined.x}catch(e){console.log(e.constructor.name+": "+e.message)}; try{null.x}catch(e){console.log(e.constructor.name+": "+e.message)}`,
    lua: `local ok, e = pcall(function() return J.prop(nil, "x") end)
          local er = J.errorAJS(e)
          console.log(er.name .. ": " .. er.message)
          local ok2, e2 = pcall(function() return J.prop(J.NULO, "x") end)
          local er2 = J.errorAJS(e2)
          console.log(er2.name .. ": " .. er2.message)`,
  },
  {
    nombre: "lectura de propiedades de objeto",
    js: `const o={a:1,b:"x",c:{d:2}};console.log(o.a, o.b, o.c.d, o.z, o["a"], Object.keys(o).join("|"))`,
    lua: `local o = J.obj("a",1,"b","x","c",J.obj("d",2))
          console.log(J.prop(o,"a"), J.prop(o,"b"), J.prop(J.prop(o,"c"),"d"), J.prop(o,"z"),
            J.at(o,"a"), J.str(J.claves(o):join("|")))`,
  },
  {
    nombre: "Object.keys con claves numéricas primero",
    js: `const o={b:1,"2":2,a:3,"0":4,"10":5};o[1]=6;console.log(Object.keys(o).join(","))`,
    lua: `local o = J.obj("b",1,"2",2,"a",3,"0",4,"10",5)
          J.escribe(o, 1, 6)
          console.log(J.str(J.claves(o):join(",")))`,
  },
  {
    nombre: "for-in recorre en orden de JS",
    js: `const o={z:1,1:"uno",y:2,10:"diez",a:3};let s="";for(const k in o){s+=k+o[k]+" "};console.log(s)`,
    lua: `local o = J.obj("z",1,"1","uno","y",2,"10","diez","a",3)
          local ks = J.claves(o)
          local parts = {}
          for i = 0, ks.length - 1 do
            local k = ks[i]
            parts[#parts+1] = J.str(k) .. J.str(J.prop(o,k)) .. " "
          end
          console.log(table.concat(parts))`,
  },
  {
    nombre: "escribir, borrar y pertenece",
    js: `const o={a:1};o.b=2;o["c"]=3;delete o.a;console.log(Object.keys(o).join(","), "b" in o, "a" in o, o.a)`,
    lua: `local o = J.obj("a",1)
          J.escribe(o, "b", 2)
          J.escribe(o, "c", 3)
          J.borra(o, "a")
          console.log(J.str(J.claves(o):join(",")), J.pertenece(o,"b"), J.pertenece(o,"a"), J.prop(o,"a"))`,
  },
  {
    nombre: "in sobre arreglos y cadenas",
    js: `console.log(0 in [7], "length" in [7], 5 in [7], "0" in [7], 1 in "abc")`,
    lua: `local ok, e = pcall(function() return J.pertenece("abc", 1) end)
          console.log(J.pertenece(J.arr(7),0), J.pertenece(J.arr(7),"length"),
            J.pertenece(J.arr(7),5), J.pertenece(J.arr(7),"0"), ok, ok and nil or "TypeError")`,
    limite: "`in` sobre una cadena lanza en JS; el prelude también, pero nil no distingue null/undefined",
  },
  {
    nombre: "Object.values, entries y fromEntries",
    js: `const o={b:2,a:1};console.log(Object.values(o).join(","), JSON.stringify(Object.entries(o)), Object.keys(Object.fromEntries([["x",1],["y",2]])).join(""))`,
    lua: `local o = J.obj("b",2,"a",1)
          console.log(J.str(J.Object.values(o):join(",")),
            J.JSON.stringify(J.Object.entries(o)),
            J.str(J.Object.keys(J.Object.fromEntries(J.arr(J.arr("x",1), J.arr("y",2)))):join("")))`,
  },
  {
    nombre: "Object.assign y hasOwn",
    js: `const t={a:1};Object.assign(t,{b:2},{c:3});console.log(JSON.stringify(t), Object.hasOwn(t,"b"), Object.hasOwn(t,"z"), Object.hasOwn({},"toString"))`,
    lua: `local t = J.obj("a",1)
          J.Object.assign(t, J.obj("b",2), J.obj("c",3))
          console.log(J.JSON.stringify(t), J.Object.hasOwn(t,"b"), J.Object.hasOwn(t,"z"),
            J.Object.hasOwn(J.obj(), "toString"))`,
  },
  {
    nombre: "desestructuración de objeto con resto",
    js: `const {a, ...resto} = {a:1,b:2,c:3};console.log(a, JSON.stringify(resto))`,
    lua: `local src = J.obj("a",1,"b",2,"c",3)
          local a = J.prop(src,"a")
          local resto = J.restObj(src, {"a"})
          console.log(a, J.JSON.stringify(resto))`,
  },
  {
    nombre: "desestructuración de arreglo con hueco y resto",
    js: `const [p,,...r] = [1,2,3,4];console.log(p, JSON.stringify(r))`,
    lua: `local src = J.arr(1,2,3,4)
          local p = J.at(src, 0)
          local r = J.rest(src, 2)
          console.log(p, J.JSON.stringify(r))`,
  },

  // ============================================================ JSON
  {
    nombre: "JSON.stringify de anidados con orden de claves",
    js: `const o={b:1,"2":2,a:{x:[1,"dos",null],y:undefined,z:function(){}}};console.log(JSON.stringify(o))`,
    lua: `local o = J.obj("b",1,"2",2,"a",J.obj("x",J.arr(1,"dos",J.NULO),"y",nil,"z",function() end))
          console.log(J.JSON.stringify(o))`,
  },
  {
    nombre: "JSON.stringify de números",
    js: `console.log(JSON.stringify([1e21,0.1+0.2,-0,NaN,Infinity,1/3,2**53]))`,
    lua: `console.log(J.JSON.stringify(J.arr(1e21, J.add(0.1,0.2), -0.0, 0.0/0.0, math.huge, 1/3, J.pow(2,53))))`,
  },
  {
    nombre: "JSON.stringify con escapes y cadena raíz",
    js: `console.log(JSON.stringify("a\\"b\\\\c\\nd"), JSON.stringify("é"))`,
    lua: `console.log(J.JSON.stringify("a\\"b\\\\c\\nd"), J.JSON.stringify("é"))`,
  },
  {
    nombre: "JSON.stringify con space",
    js: `console.log(JSON.stringify({a:[1,2]},null,2))`,
    lua: `console.log(J.JSON.stringify(J.obj("a",J.arr(1,2)), nil, 2))`,
  },
  {
    nombre: "JSON.stringify de Map/Set y función raíz",
    js: `console.log(JSON.stringify(new Map([[1,2]])), JSON.stringify(new Set([1])), String(JSON.stringify(function(){})))`,
    lua: `console.log(J.JSON.stringify(J.map(J.arr(J.arr(1,2)))), J.JSON.stringify(J.set(J.arr(1))),
      J.str(J.JSON.stringify(function() end)))`,
  },
  {
    nombre: "JSON.parse básico",
    js: `const o=JSON.parse('{"a":[1,2.5,true,null],"b":{"c":"x\\\\ny"}}');console.log(o.a[1], o.a[2], o.b.c.length, o.a[3]===null, JSON.stringify(Object.keys(o)))`,
    lua: `local o = J.JSON.parse("{\\"a\\":[1,2.5,true,null],\\"b\\":{\\"c\\":\\"x\\\\ny\\"}}")
          console.log(J.at(J.prop(o,"a"),1), J.at(J.prop(o,"a"),2),
            J.prop(J.prop(J.prop(o,"b"),"c"),"length"), J.eq(J.at(J.prop(o,"a"),3), J.NULO),
            J.JSON.stringify(J.Object.keys(o)))`,
  },
  {
    nombre: "JSON.parse de números y unicode",
    js: `console.log(JSON.parse("-1e3"), JSON.parse("0.5"), JSON.parse('"\\u00e9"'), JSON.parse('"\\ud83d\\ude00"'), JSON.parse("[ ]").length)`,
    lua: `console.log(J.JSON.parse("-1e3"), J.JSON.parse("0.5"), J.JSON.parse("\\"\\\\u00e9\\""),
      J.JSON.parse("\\"\\\\ud83d\\\\ude00\\""), J.prop(J.JSON.parse("[ ]"), "length"))`,
  },
  {
    nombre: "JSON.parse de errores",
    js: `for (const t of ["{", "[1,", "", "nul", "{a:1}", "01", '"ab']) { try{JSON.parse(t)}catch(e){console.log(e.constructor.name+": "+e.message)} }`,
    lua: `for _, t in ipairs({"{", "[1,", "", "nul", "{a:1}", "01", "\\"ab"}) do
          local ok, e = pcall(function() return J.JSON.parse(t) end)
          if not ok then
            local er = J.errorAJS(e)
            console.log(er.name .. ": " .. er.message)
          end
        end`,
  },

  // ============================================================ clases
  {
    nombre: "clase con constructor, campos y método",
    js: `class Animal { constructor(nombre){ this.nombre=nombre; this.patas=4 } hablar(){ return this.nombre + " hace ruido" } }
const a=new Animal("Vaca");console.log(a.hablar(), a.patas, a.nombre, JSON.stringify(Object.keys(a)))`,
    lua: `local Animal = J.clase(J.OBJETO, function(self, nombre)
            J.campo(self, "nombre", nombre)
            J.campo(self, "patas", 4)
          end)
          function Animal:hablar() return J.add(self.nombre, " hace ruido") end
          Animal:fin()
          local a = J.nuevo(Animal, "Vaca")
          console.log(a:hablar(), a.patas, a.nombre, J.JSON.stringify(J.Object.keys(a)))`,
  },
  {
    nombre: "herencia con super y campos después del super",
    js: `class A { constructor(x){ this.x=x } ver(){ return "A" + this.x } }
class B extends A { constructor(x,y){ super(x); this.y=y } ver(){ return "B" + this.x + this.y } }
const b=new B(1,2);console.log(b.ver(), b.x, b.y, b instanceof B, b instanceof A, new A(9) instanceof B, b instanceof Object)`,
    lua: `local A = J.clase(J.OBJETO, function(self, x) self.x = x end)
          function A:ver() return J.add("A", self.x) end
          A:fin()
          local B = J.clase(A, function(self, x, y)
            J.super(A, self, x)
            self.y = y
          end)
          function B:ver() return J.add(J.add("B", self.x), self.y) end
          B:fin()
          local b = J.nuevo(B, 1, 2)
          console.log(b:ver(), b.x, b.y, J.instanceOf(b,B), J.instanceOf(b,A),
            J.instanceOf(J.nuevo(A,9), B), J.instanceOf(b, J.OBJETO))`,
  },
  {
    nombre: "clase sin constructor hereda el de la base",
    js: `class A { constructor(x){ this.x=x*2 } }
class C extends A {}
console.log(new C(3).x, new A(3).x)`,
    lua: `local A = J.clase(J.OBJETO, function(self, x) self.x = J.mul(x, 2) end)
          A:fin()
          local C = J.clase(A)
          C:fin()
          console.log(J.nuevo(C, 3).x, J.nuevo(A, 3).x)`,
  },
  {
    nombre: "super.metodo() en un método",
    js: `class A { constructor(){ this.nombre = "A" } saluda(){ return "hola " + this.nombre } }
class B extends A { constructor(){ super(); this.nombre="B" } saluda(){ return super.saluda() + "!" } }
console.log(new B().saluda(), new A().saluda())`,
    lua: `local A = J.clase(J.OBJETO, function(self) self.nombre = "A" end)
          function A:saluda() return J.add("hola ", self.nombre) end
          A:fin()
          local B = J.clase(A, function(self) J.super(A, self) self.nombre = "B" end)
          function B:saluda() return J.add((J.met(J.SUPER, "saluda"))(J.SUPER), "!") end
          B:fin()
          console.log(J.nuevo(B):saluda(), J.nuevo(A):saluda())`,
  },
  {
    nombre: "métodos estáticos y campos estáticos",
    js: `class F { static doble(x){ return x*2 } static versión = 3 }
console.log(F.doble(21), F.versión)`,
    lua: `local F = J.clase(J.OBJETO)
          function F.doble(self, x) return J.mul(x, 2) end
          J.campoEstatico(F, "versión", 3)
          F:fin()
          console.log(J.met(F, "doble")(F, 21), J.prop(F, "versión"))`,
  },
  {
    nombre: "this implícito: método guardado en variable",
    js: `class A { constructor(){ this.n=7 } dame(){ return this.n } }
const a=new A();const f=a.dame.bind(a);console.log(f(), a.dame())`,
    lua: `local A = J.clase(J.OBJETO, function(self) self.n = 7 end)
          function A:dame() return self.n end
          A:fin()
          local a = J.nuevo(A)
          local f = J.met(a, "dame")
          console.log(f(a), a:dame())`,
  },

  // ============================================================ Map y Set
  {
    nombre: "Map básico y con claves tabla",
    js: `const m=new Map();const k={id:1};m.set("a",1);m.set(k,"tabla");m.set(NaN,"nan");
console.log(m.get("a"), m.get(k), m.size, m.has("z"), m.get(NaN)); m.delete("a"); console.log(m.size, [...m.keys()].join(","), [...m.entries()].map(e=>e[0]+":"+e[1]).join(" "))`,
    lua: `local m = J.map()
          local k = J.obj("id",1)
          J.met(m,"set")(m,"a",1)
          J.met(m,"set")(m,k,"tabla")
          J.met(m,"set")(m,0.0/0.0,"nan")
          console.log(J.met(m,"get")(m,"a"), J.met(m,"get")(m,k), J.prop(m,"size"),
            J.met(m,"has")(m,"z"), J.met(m,"get")(m,0.0/0.0))
          J.met(m,"delete")(m,"a")
          console.log(J.prop(m,"size"),
            J.str(J.iterador(J.met(m,"keys")(m)):join(",")),
            table.concat((function() local r={} local es=J.iterador(J.met(m,"entries")(m))
              for i=0,J.largo(es)-1 do local e=es[i]
                r[#r+1]=J.str(J.at(e,0)) .. ":" .. J.str(J.at(e,1)) end
              return r end)(), " "))`,
  },
  {
    nombre: "Map recorre en orden de inserción tras borrar",
    js: `const m=new Map([["a",1],["b",2],["c",3]]);m.delete("b");m.set("d",4);const s=[];m.forEach((v,k)=>s.push(k+"="+v));console.log(s.join(" "))`,
    lua: `local m = J.map(J.arr(J.arr("a",1), J.arr("b",2), J.arr("c",3)))
          J.met(m,"delete")(m,"b")
          J.met(m,"set")(m,"d",4)
          local s = J.arr()
          m:forEach(function(v, k) s:push(J.add(J.add(k, "="), J.str(v))) end)
          console.log(J.str(s:join(" ")))`,
  },
  {
    nombre: "Set: add, has, size, iterador",
    js: `const st=new Set([1,2,2,3]);console.log(st.size, st.has(2), st.has(4), [...st].join("-")); st.delete(1); console.log(st.size, String(st))`,
    lua: `local st = J.set(J.arr(1,2,2,3))
          console.log(J.prop(st,"size"), J.met(st,"has")(st,2), J.met(st,"has")(st,4),
            J.str(J.iterador(st):join("-")))
          J.met(st,"delete")(st,1)
          console.log(J.prop(st,"size"), J.str(st))`,
  },
  {
    nombre: "iterar Map, Set y cadenas con J.it",
    js: `console.log([...new Set(["a","b"])].join(""), [..."日本"].reverse().join(""), [...new Map([["k",1]])].map(e=>e.join("#")).join(""))`,
    lua: `console.log(J.str(J.iterador(J.set(J.arr("a","b"))):join("")),
      J.str(J.iterador("日本"):reverse():join("")),
      J.str(J.iterador(J.map(J.arr(J.arr("k",1)))):map(function(e) return J.str(J.iterador(e):join("#")) end):join("")))`,
  },

  // ============================================================ console
  {
    nombre: "console.log de arreglo anidado",
    js: `console.log([1,'a',[2]]);console.log([]);console.log([[]]);console.log([[1,2],[3,4]])`,
    lua: `console.log(J.arr(1,"a",J.arr(2)))
          console.log(J.arr())
          console.log(J.arr(J.arr()))
          console.log(J.arr(J.arr(1,2), J.arr(3,4)))`,
  },
  {
    nombre: "console.log de objetos y claves raras",
    js: `console.log({a:1,b:'x'});console.log({'a b':1,'2':3,'':4});console.log({});console.log({a:{b:{c:1}}})`,
    lua: `console.log(J.obj("a",1,"b","x"))
          console.log(J.obj("a b",1,"2",3,"",4))
          console.log(J.obj())
          console.log(J.obj("a", J.obj("b", J.obj("c", 1))))`,
  },
  {
    nombre: "console.log de primitivos",
    js: `console.log(1, -0, NaN, Infinity, -Infinity, true, false, null, undefined, "text", "")`,
    lua: `console.log(1, -0.0, 0.0/0.0, math.huge, -math.huge, true, false, J.NULO, nil, "text", "")`,
  },
  {
    nombre: "console.log de arreglo largo pasa a multilínea",
    js: `console.log(["aaaaaaaaaa","bbbbbbbbbb","cccccccccc","dddddddddd","eeeeeeeeee","ffffffffff","gggggggg"])`,
    lua: `console.log(J.arr("aaaaaaaaaa","bbbbbbbbbb","cccccccccc","dddddddddd","eeeeeeeeee",
      "ffffffffff","gggggggg"))`,
  },
  {
    nombre: "console.log de objeto largo pasa a multilínea",
    js: `const o={};for(const k of ["aaaaaaaaaa","bbbbbbbbbb","cccccccccc","dddddddddd","eeeeeeeeee","ffffffffff","gggggggg"])o[k]=k;console.log(o)`,
    lua: `local o = J.obj()
          for _, k in ipairs({"aaaaaaaaaa","bbbbbbbbbb","cccccccccc","dddddddddd","eeeeeeeeee",
                              "ffffffffff","gggggggg"}) do
            J.escribe(o, k, k)
          end
          console.log(o)`,
  },
  {
    nombre: "console.log de Map, Set y cadena con comillas",
    js: `console.log(new Map([[1,'a']]));console.log(new Set(["a"]));console.log("it's \\"d\\"");console.log("a\\tb")`,
    lua: `console.log(J.map(J.arr(J.arr(1,"a"))))
          console.log(J.set(J.arr("a")))
          console.log("it's \\"d\\"")
          console.log("a\\tb")`,
  },
  {
    nombre: "console.log con especificadores",
    js: `console.log("%s|%d|%i|%f|%%", "x", 3.7, 3.7, 3.7, 1);console.log("%s=%o","a",{b:1});console.log("50%", 1)`,
    lua: `console.log("%s|%d|%i|%f|%%", "x", 3.7, 3.7, 3.7, 1)
          console.log("%s=%o", "a", J.obj("b",1))
          console.log("50%", 1)`,
  },
  {
    nombre: "console.log de estructura circular y profunda",
    js: `const o={n:{m:{p:{q:1}}}};const c={x:1};c.self=c;console.log(o);console.log(c)`,
    lua: `local o = J.obj("n", J.obj("m", J.obj("p", J.obj("q", 1))))
          local c = J.obj("x",1)
          J.escribe(c, "self", c)
          console.log(o)
          console.log(c)`,
  },
  {
    nombre: "console.log de número 1e21 y decimales largos",
    js: `console.log([1e21, 123456789012345680000, 1/7, 5e-324, 2**100])`,
    lua: `console.log(J.arr(1e21, 123456789012345680000, 1/7, 5e-324, J.pow(2,100)))`,
  },

  // ============================================================ errores
  {
    nombre: "J.errorAJS de un error de Lua",
    js: `try{null.x}catch(e){console.log(e.constructor.name, JSON.stringify(e.message))}
try{JSON.parse("{")}catch(e){console.log(e.constructor.name)}`,
    lua: `local ok, e = pcall(function() error("TypeError: Cannot read properties of null (reading 'x')") end)
local er = J.errorAJS(e)
console.log(er.name, J.JSON.stringify(er.message))
local ok2, e2 = pcall(function() return J.JSON.parse("{") end)
console.log(J.errorAJS(e2).name)`,
  },
  {
    nombre: "J.lanza preserva el valor",
    js: `try{throw {code:7}}catch(e){console.log(e.code)}; try{throw "texto"}catch(e){console.log(e)}; try{throw 42}catch(e){console.log(e)}`,
    lua: `local ok, e = pcall(function() J.lanza(J.obj("code",7)) end)
          console.log(J.prop(e,"code"))
          local ok2, e2 = pcall(function() J.lanza("texto") end)
          console.log(e2)
          local ok3, e3 = pcall(function() J.lanza(42) end)
          console.log(e3)`,
  },
  {
    nombre: "catch con valor de arreglo",
    js: `try{throw [1,2]}catch(e){console.log(Array.isArray(e), e.length, String(e))}`,
    lua: `local ok, e = pcall(function() J.lanza(J.arr(1,2)) end)
          console.log(J.esArreglo(e), J.prop(e,"length"), J.str(e))`,
  },
  {
    nombre: "J.cierra corre el finally al salir del ámbito",
    js: `function f(){ try { return "cuerpo" } finally { console.log("fin") } }
console.log(f())
function g(){ try { throw "boom" } finally { console.log("fin2") } }
try{g()}catch(e){console.log("capturado", e)}`,
    lua: `local function f()
            local _ <close> = J.cierra(function() console.log("fin") end)
            return "cuerpo"
          end
          console.log(f())
          local function g()
            local _ <close> = J.cierra(function() console.log("fin2") end)
            J.lanza("boom")
          end
          local ok, e = pcall(g)
          if not ok then console.log("capturado", e) end`,
  },
  {
    nombre: "J.cierra con error dentro del close",
    js: `try{ (function(){ try { return 1 } finally { throw "cerró mal" } })() } catch(e){ console.log("llega", e) }`,
    lua: `local ok, e = pcall(function()
            local _ <close> = J.cierra(function() J.lanza("cerró mal") end)
            return 1
          end)
          if not ok then console.log("llega", J.errorAJS(e)) end`,
  },

  // ============================================================ programas mixtos
  {
    nombre: "programa: contornos del cantonés (arreglos, cadenas, tabla)",
    js: `const tonos = [
  { n: 1, forma: "high level", numero: 55 },
  { n: 2, forma: "high rising", numero: 25 },
  { n: 3, forma: "mid level", numero: 33 },
  { n: 4, forma: "low falling", numero: 21 },
  { n: 5, forma: "low rising", numero: 13 },
  { n: 6, forma: "low level", numero: 22 }
];
for (const t of tonos) {
  console.log("#" + t.n + " " + t.forma.toUpperCase().padStart(14) + " " + String(t.numero).repeat(2));
}`,
    lua: `local tonos = J.arr(
      J.obj("n",1,"forma","high level","numero",55),
      J.obj("n",2,"forma","high rising","numero",25),
      J.obj("n",3,"forma","mid level","numero",33),
      J.obj("n",4,"forma","low falling","numero",21),
      J.obj("n",5,"forma","low rising","numero",13),
      J.obj("n",6,"forma","low level","numero",22))
    for _, t in J.it(tonos) do
      local forma = J.prop(t, "forma")
      local mayus = (J.met(forma, "toUpperCase"))(forma)
      local rell = (J.met(mayus, "padStart"))(mayus, 14)
      local num = J.str(J.prop(t, "numero"))
      console.log(J.add(J.add(J.add(J.add(J.add("#", J.str(J.prop(t, "n"))), " "), rell), " "),
        (J.met(num, "repeat"))(num, 2)))
    end`,
  },
  {
    nombre: "programa: frecuencia de palabras con Map y sort",
    js: `const texto = "tono tono alto alto alto bajo medio medio";
const cuentas = new Map();
for (const p of texto.split(" ")) cuentas.set(p, (cuentas.get(p) ?? 0) + 1);
const orden = [...cuentas].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
console.log(orden.map(([p, c]) => p + ":" + c).join(" "));
console.log(cuentas.size, cuentas.get("alto"), [...cuentas.keys()].join("-"))`,
    lua: `local texto = "tono tono alto alto alto bajo medio medio"
local cuentas = J.map()
for _, p in J.it(J.met(texto, "split")(texto, " ")) do
  local antes = J.met(cuentas, "get")(cuentas, p)
  if antes == nil then antes = 0 end
  J.met(cuentas, "set")(cuentas, p, J.add(antes, 1))
end
local orden = J.iterador(cuentas):sort(function(a, b)
  local d = J.sub(J.at(b, 1), J.at(a, 1))
  if d ~= 0 then return d end
  return J.met(J.at(a, 0), "localeCompare")(J.at(a, 0), J.at(b, 0))
end)
local partes = J.arr()
for _, e in J.it(orden) do
  J.met(partes, "push")(partes, J.add(J.add(J.at(e, 0), ":"), J.str(J.at(e, 1))))
end
console.log(J.str(J.met(partes, "join")(partes, " ")))
console.log(J.prop(cuentas, "size"), J.met(cuentas, "get")(cuentas, "alto"),
  J.str(J.met(J.iterador(J.met(cuentas, "keys")(cuentas)), "join")(J.iterador(J.met(cuentas, "keys")(cuentas)), "-")))`,
  },
  {
    nombre: "programa: clases con herencia y for-of",
    js: `class Nota { constructor(titulo, valor){ this.titulo = titulo; this.valor = valor }
  texto(){ return this.titulo + " = " + this.valor } }
class Bonus extends Nota { constructor(titulo, valor, extra){ super(titulo, valor); this.extra = extra }
  texto(){ return super.texto() + " +" + this.extra }
  total(){ return this.valor + this.extra } }
const items = [new Nota("a",10), new Bonus("b",20,5), new Bonus("c",1,2)];
let suma = 0;
for (const it of items) { if (it instanceof Bonus) suma += it.total(); console.log(it.texto()) }
console.log("total", suma, items.map(i => i.texto()).join("|"))`,
    lua: `local Nota = J.clase(J.OBJETO, function(self, titulo, valor)
      J.campo(self, "titulo", titulo)
      J.campo(self, "valor", valor)
    end)
    function Nota:texto() return J.add(J.add(self.titulo, " = "), J.str(self.valor)) end
    Nota:fin()
    local Bonus = J.clase(Nota, function(self, titulo, valor, extra)
      J.super(Nota, self, titulo, valor)
      self.extra = extra
    end)
    function Bonus:texto() return J.add(J.add(J.SUPER.texto(), " +"), J.str(self.extra)) end
    function Bonus:total() return J.add(self.valor, self.extra) end
    Bonus:fin()
    local items = J.arr(J.nuevo(Nota,"a",10), J.nuevo(Bonus,"b",20,5), J.nuevo(Bonus,"c",1,2))
    local suma = 0
    for _, it in J.it(items) do
      if J.instanceOf(it, Bonus) then suma = J.add(suma, it:total()) end
      console.log(it:texto())
    end
    console.log("total", suma, J.str(items:map(function(i) return i:texto() end):join("|")))`,
  },
  {
    nombre: "programa: reduce, destructuración y plantilla",
    js: `const ventas = [["manzana",3,1.5],["pera",2,2.25],["kiwi",5,0.75]];
const total = ventas.reduce((s,[n,c,p]) => s + c*p, 0);
const nombres = ventas.map(([n]) => n.toUpperCase());
console.log(total.toFixed(2), nombres.join(","), ventas.length, ventas.some(([,c]) => c>4))`,
    lua: `local ventas = J.arr(J.arr("manzana",3,1.5), J.arr("pera",2,2.25), J.arr("kiwi",5,0.75))
    local total = ventas:reduce(function(s, e)
      local c = J.at(e,1)
      local p = J.at(e,2)
      return J.add(s, J.mul(c,p))
    end, 0)
    local nombres = ventas:map(function(e)
      local n0 = J.at(e,0)
      return (J.met(n0, "toUpperCase"))(n0) end)
    console.log((J.met(total,"toFixed"))(total,2), J.str(nombres:join(",")),
      J.prop(ventas,"length"),
      ventas:some(function(e) return J.mayor(J.at(e,1), 4) end))`,
  },
  {
    nombre: "programa: Object.entries, filter y join",
    js: `const config = { host:"localhost", port:8080, debug:true, retries:0 };
const lineas = Object.entries(config).filter(([k,v]) => v !== 0 && v !== false).map(([k,v]) => k+"="+v);
console.log(lineas.join("; "), Object.keys(config).length, lineas.length)`,
    lua: `local config = J.obj("host","localhost","port",8080,"debug",true,"retries",0)
    local lineas = J.arr()
    for _, e in J.it(J.Object.entries(config)) do
      local v = J.at(e,1)
      if not J.strictEq(v, 0) and v ~= false then
        lineas:push(J.add(J.add(J.at(e,0), "="), J.str(v)))
      end
    end
    console.log(J.str(lineas:join("; ")), J.prop(J.Object.keys(config),"length"), J.prop(lineas,"length"))`,
  },
  {
    nombre: "programa: bucle numérico con while y postfix",
    js: `let i = 0, out = [];
while (i < 5) { out.push(i++); if (i === 3) break }
do { out.push(-i) } while (false);
for (let j = 3; j >= 0; j--) out.push(j * 2);
console.log(out.join(","))`,
    lua: `local i = 0
    local out = J.arr()
    while J.menor(i, 5) do
      local v = i
      i = J.add(i, 1)
      out:push(v)
      if J.strictEq(i, 3) then break end
    end
    out:push(J.neg(i))
    local j = 3
    while J.mayorIg(j, 0) do
      out:push(J.mul(j, 2))
      j = J.dec(j)
    end
    console.log(out:join(","))`,
  },
  {
    nombre: "programa: memoización con Map y recursión",
    js: `const memo = new Map([[0,0],[1,1]]);
function fib(n){ if (!memo.has(n)) memo.set(n, fib(n-1) + fib(n-2)); return memo.get(n) }
console.log(fib(30), memo.size, fib(50))`,
    lua: `local memo = J.map(J.arr(J.arr(0,0), J.arr(1,1)))
    local fib
    fib = function(n)
      if not J.met(memo,"has")(memo,n) then
        J.met(memo,"set")(memo,n,J.add(fib(J.sub(n,1)), fib(J.sub(n,2))))
      end
      return J.met(memo,"get")(memo,n)
    end
    console.log(fib(30), J.prop(memo,"size"), fib(50))`,
  },
  {
    nombre: "programa: prueba de estilo Node con mezcla larga",
    js: `const fila = ["uno","dos","tres","cuatro","cinco","seis","siete","ocho","nueve","diez"];
console.log(fila);
console.log(fila.map((s,i) => i + ":" + s));
console.log("fin", fila.length)`,
    lua: `local fila = J.arr("uno","dos","tres","cuatro","cinco","seis","siete","ocho","nueve","diez")
    console.log(fila)
    console.log(fila:map(function(s, i) return J.add(J.add(J.str(i), ":"), J.str(s)) end))
    console.log("fin", J.prop(fila,"length"))`,
    limite: "el corte de línea de Node para contenedores largos es heurístico; ver el límite de console.log",
  },
  {
    nombre: "J.arrDe de una tabla de Lua",
    js: `console.log([1,2,3].length, [1,"a",true].map(x=>typeof x).join(","))`,
    lua: `console.log(J.prop(J.arrDe({1,2,3}),"length"),
      J.str(J.arrDe({1,"a",true}):map(function(x) return J.typeof(x) end):join(",")))`,
  },
  {
    nombre: "spread en llamada de un método del prelude",
    js: `console.log(Math.max(...[3,9,2]), Math.max(-1,-2), Math.min(...["5","1"]))`,
    lua: `console.log(J.Math.max(J.despl(J.arr(3,9,2))), J.Math.max(-1,-2),
      J.Math.min(J.despl(J.arr("5","1"))))`,
  },
  {
    nombre: "spread en arreglo y objeto",
    js: `const a=[1,2];const o={x:1,y:2};console.log([...a,3,...[4,5]].join(","), JSON.stringify({...{p:1},...o,q:3}))`,
    lua: `local a = J.arr(1, 2)
local o = J.obj("x", 1, "y", 2)
console.log(J.str(J.met(J.arr(J.ext(a), 3, J.ext(J.arr(4, 5))), "join")(J.arr(J.ext(a), 3, J.ext(J.arr(4, 5))), ",")),
  J.JSON.stringify(J.obj(J.extinto(J.obj("p", 1)), J.extinto(o), "q", 3)))`,
  },
  {
    nombre: "J.extinto con cadena (spread de string en objeto)",
    js: `console.log(JSON.stringify({... "abc"}), [..."abc"].join("-"), Object.keys({..."abc"}).join(","))`,
    lua: `console.log(J.JSON.stringify(J.extinto(J.obj(), "abc")),
      J.str(J.iterador("abc"):join("-")),
      J.str(J.Object.keys(J.extinto(J.obj(), "abc")):join(",")))`,
  },
  {
    nombre: "argumentos variables de una función traducida",
    js: `function suma(...ns){ return ns.reduce((a,b)=>a+b, 0) }
console.log(suma(1,2,3), suma(), suma(9), suma(1,2,3,4,5))`,
    lua: `local function suma(...)
      local ns = J.args(...)
      return ns:reduce(function(a, b) return J.add(a,b) end, 0)
    end
    console.log(suma(1,2,3), suma(), suma(9), suma(1,2,3,4,5))`,
  },
  {
    nombre: "apply implícito: Math.max.apply y Function.length",
    js: `function suma(a, b) { return a + b + 1000 }
const ligada = suma.bind(null, 1);
console.log(Math.max.apply(null,[4,7]), Math.max.apply(null,[-3,-7]), Math.min.length, Number.isInteger.length, suma.call(null,2,3), ligada(4), ligada.length, [1,2].length)`,
    lua: `local function suma(a, b) return J.add(J.add(a, b), 1000) end
J._aridad[suma] = 2
local ligada = J.met(suma, "bind")(suma, J.NULO, 1)
console.log(J.met(J.Math.max, "apply")(J.Math.max, J.NULO, J.arr(4, 7)),
  J.met(J.Math.max, "apply")(J.Math.max, J.NULO, J.arr(-3, -7)),
  J.prop(J.Math.min, "length"), J.prop(J.Number.isInteger, "length"),
  J.met(suma, "call")(suma, J.NULO, 2, 3),
  ligada(4), J.prop(ligada, "length"), J.prop(J.arr(1, 2), "length"))`,
  },
  {
    nombre: "una línea muy larga de consola",
    js: `console.log("alpha", "bravo charlie", 1234567890, { delta: "echo foxtrot" }, ["golf","hotel"])`,
    lua: `console.log("alpha", "bravo charlie", 1234567890,
      J.obj("delta","echo foxtrot"), J.arr("golf","hotel"))`,
  },

  // ============================================================ más cobertura
  {
    nombre: "Number, String y Boolean como funciones",
    js: `console.log(Number("42"), Number(""), Number(" "), Number(true), String(42), String(true), String([1,2]), String(null), Boolean(0), Boolean("0"), Boolean([]), Boolean(undefined))`,
    lua: `console.log(J.Number("42"), J.Number(""), J.Number(" "), J.Number(true), J.String(42),
      J.String(true), J.String(J.arr(1,2)), J.String(J.NULO), J.Boolean(0), J.Boolean("0"),
      J.Boolean(J.arr()), J.Boolean(nil))`,
  },
  {
    nombre: "parseInt y parseFloat con bases",
    js: `console.log(parseInt("42px"), parseInt("  0x1f"), parseInt("7",8), parseInt("8",8), parseInt("-1.9"), parseInt("abc",16), parseFloat("3.14xyz"), parseFloat(".5e2"), parseFloat("Infinity"), Number("0x10"))`,
    lua: `console.log(J.parseInt("42px"), J.parseInt("  0x1f"), J.parseInt("7",8), J.parseInt("8",8),
      J.parseInt("-1.9"), J.parseInt("abc",16), J.parseFloat("3.14xyz"), J.parseFloat(".5e2"),
      J.parseFloat("Infinity"), J.Number("0x10"))`,
  },
  {
    nombre: "toString con base y toFixed/exponent",
    js: `console.log((255).toString(16), (0.5).toString(2), (-42).toString(36), (123.456).toFixed(2), (0.000123).toExponential(2), (255).toString(2).padStart(8,"0"))`,
    lua: `console.log((J.met(255,"toString"))(255,16), (J.met(0.5,"toString"))(0.5,2),
      (J.met(-42,"toString"))(-42,36), (J.met(123.456,"toFixed"))(123.456,2),
      (J.met(0.000123,"toExponential"))(0.000123,2),
      (J.met((J.met(255,"toString"))(255,2),"padStart"))((J.met(255,"toString"))(255,2),8,"0"))`,
  },
  {
    nombre: "Math: sign, trunc, cbrt, hypot, clz32, fround",
    js: `console.log(Math.sign(-3), Math.sign(0), Math.sign(-0), Math.trunc(-4.7), Math.cbrt(27), Math.hypot(3,4), Math.clz32(1), Math.clz32(0), Math.fround(1.1), Math.round(-2.5), Math.hypot())`,
    lua: `console.log(J.Math.sign(-3), J.Math.sign(0), J.Math.sign(-0.0), J.Math.trunc(-4.7),
      J.Math.cbrt(27), J.Math.hypot(3,4), J.Math.clz32(1), J.Math.clz32(0), J.Math.fround(1.1),
      J.Math.round(-2.5), J.Math.hypot())`,
  },
  {
    nombre: "arreglo: lastIndexOf, includes, at, fill, copyWithin",
    js: `const a=[1,2,3,2,1];console.log(a.lastIndexOf(2), a.includes(3), a.includes(9), a.at(-2), a.at(99));
const b=[0,0,0,0,0];b.fill(7,1,3);b.copyWithin(0,3);console.log(b.join(","));
const c=["x","y","z"];c.reverse(); console.log(c.join(""), c.length)`,
    lua: `local a = J.arr(1,2,3,2,1)
          console.log(a:lastIndexOf(2), a:includes(3), a:includes(9), a:at(-2), a:at(99))
          local b = J.arr(0,0,0,0,0)
          b:fill(7,1,3)
          b:copyWithin(0,3)
          console.log(J.str(b:join(",")))
          local c = J.arr("x","y","z")
          c:reverse()
          console.log(J.str(c:join("")), J.prop(c,"length"))`,
  },
  {
    nombre: "join con huecos y valores raros",
    js: `const a=[1,null,undefined,2,,3];console.log(a.join("|"), a.join(), String(a))`,
    lua: `local a = J.arr(1,J.NULO,nil,2)
          a[5] = 3
          console.log(J.str(a:join("|")), J.str(a:join()), J.str(a))`,
  },
  {
    nombre: "sort con undefined, NaN y comparador",
    js: `console.log([3,1,undefined,2].sort().join(","), [1,10,2].sort().join(","), [1,10,2].sort((a,b)=>a-b).join(","), [NaN,1].sort().length)`,
    lua: `console.log(J.str(J.arr(3,1,nil,2):sort():join(",")),
      J.str(J.arr(1,10,2):sort():join(",")),
      J.str(J.arr(1,10,2):sort(function(a,b) return J.sub(a,b) end):join(",")),
      J.prop(J.arr(0.0/0.0,1):sort(), "length"))`,
  },
  {
    nombre: "split con límite y separador vacío tras methods",
    js: `console.log("a,b,c,d".split(",",3).join("-"), "uno dos".split(" ").length, "abc".split("").reverse().join(""), "".split(",").length, "".split("").length)`,
    lua: `console.log((J.met("a,b,c,d","split"))("a,b,c,d",",",3):join("-"),
      J.largo((J.met("uno dos","split"))("uno dos"," ")),
      (J.met("abc","split"))("abc",""):reverse():join(""),
      J.largo((J.met("","split"))("",",")),
      J.largo((J.met("","split"))("","")))`,
  },
  {
    nombre: "trim, trimStart, trimEnd con espacios raros",
    js: `console.log(JSON.stringify(["  x\\t", "\\n\\u00a0y ", "\\u2003z\\r\\f"].map(s=>s.trim())), JSON.stringify(" abc ".trimStart()), JSON.stringify(" abc ".trimEnd()))`,
    lua: `local l = J.arr("  x\\t", "\\n y ", " z\\r\\f")
          local r = J.arr()
          for _, s in J.it(l) do r:push((J.met(s, "trim"))(s)) end
          console.log(J.JSON.stringify(r), J.JSON.stringify((J.met(" abc ", "trimStart"))(" abc ")),
            J.JSON.stringify((J.met(" abc ", "trimEnd"))(" abc ")))`,
  },
  {    // El BMP es exacto en los dos motores; ver `limite` para el caso astral.

    nombre: "charCodeAt y codePointAt",
    js: `console.log("A".charCodeAt(0), "日本".charCodeAt(1), "日本".codePointAt(1), "a".charCodeAt(0), "日本".length, String.fromCharCode(20320), String.fromCodePoint(0x4F60))`,
    lua: `console.log((J.met("A", "charCodeAt"))("A", 0), (J.met("日本", "charCodeAt"))("日本", 1),
  (J.met("日本", "codePointAt"))("日本", 1), (J.met("a", "charCodeAt"))("a", 0),
  J.prop("日本", "length"), J.String.fromCharCode(20320),
  J.String.fromCodePoint(0x4F60))`,
    limite: "las cadenas del prelude miden PUNTOS DE CÓDIGO, no unidades UTF-16: con un carácter astral dan length 1, charCodeAt(0) = 128512 y charAt(0) = la cadena entera, donde Node da 2, 55357 y el sustituto alto; fromCharCode y fromCodePoint coinciden. Es el contrato del encabezado (longitudes e índices en puntos de código); con texto del BMP coincide con Node",
  },
  {
    nombre: "for-of sobre arreglo modificado y sobre J.it",
    js: `const a=[1,2,3];const v=[];for (const x of a){ v.push(x*2) }; a.push(4); console.log(v.join(","), a.length)`,
    lua: `local a = J.arr(1,2,3)
          local v = J.arr()
          for _, x in J.it(a) do v:push(J.mul(x,2)) end
          a:push(4)
          console.log(J.str(v:join(",")), J.prop(a,"length"))`,
  },
  {
    nombre: "cierre sobre variable del bucle",
    js: `let s = 0; for (let i = 0; i < 3; i++) { s += i }
      let arr=[]; for (let j=0;j<3;j++){ arr.push(()=>j) }; console.log(s, arr.map(f=>f()).join(","))`,
    lua: `local s = 0
          for i = 0, 2 do s = J.add(s, i) end
          local arr = J.arr()
          for j = 0, 2 do arr:push(function() return j end) end
          console.log(s, J.str(arr:map(function(f) return J.str(f()) end):join(",")))`,
  },
  {
    nombre: "etiquetas con goto hacia delante y atrás",
    js: `let out = [];
      outer: for (let i = 0; i < 3; i++) { for (let j = 0; j < 3; j++) { if (j === 1) continue outer; if (i === 2) break outer; out.push(i + "" + j) } }
      console.log(out.join(" "))`,
    lua: `local out = J.arr()
          local i = 0
          ::outer::
          while i < 3 do
            local j = 0
            while j < 3 do
              if j == 1 then i = i + 1; goto outer end
              if i == 2 then goto fin end
              out:push(J.str(i) .. J.str(j))
              j = j + 1
            end
            i = i + 1
          end
          ::fin::
          console.log(J.str(out:join(" ")))`,
  },
  {
    nombre: "corrutín como generador de JS",
    js: `function* seq(){ for (let i=1;i<=4;i++) yield i*i }
const out = []; for (const x of seq()) out.push(x*10);
console.log(out.join(","), out.length)`,
    lua: `-- jsToLua.ts se niega a traducir function* (ese rechazo se prueba en test-j2l),
-- así que el generador llega aquí como Lua escrito a mano sobre coroutine.wrap:
-- lo que se comprueba es que el resto del prelude (push, mul, join y la longitud
-- n) itera una fuente corrutín como itera cualquier iterable de JavaScript.
local function seq()
  return coroutine.wrap(function()
    for i = 1, 4 do coroutine.yield(J.mul(i, i)) end
  end)
end
local out = J.arr()
for v in seq() do
  J.met(out, "push")(out, J.mul(v, 10))
end
console.log(J.str(J.met(out, "join")(out, ",")), J.largo(out))`,
  },
  {
    nombre: "propiedades en funciones y métodos encadenados",
    js: `const f = [1]; f.etiqueta = "fx"; f.contador = 0;
f.doble = function (y) { this.contador++; return y * 2 };
console.log(f.etiqueta, f["etiqueta"], f.doble.call(f, 21), f.contador, f.doble(5), f.contador, f.contador, (function () {}).name, f.length)`,
    lua: `local f = J.arr(1)
f.etiqueta = "fx"
f.contador = 0
local h = function (self, y) self.contador = J.add(self.contador, 1) return J.mul(y, 2) end
J.escribe(f, "doble", h)
console.log(f.etiqueta, J.prop(f, "etiqueta"), h(f, 21), f.contador,
  J.met(f, "doble")(f, 5), f.contador, J.prop(f, "contador"),
  J.prop(function () end, "name"), J.prop(f, "length"))`,
  },
  {
    nombre: "Object.freeze no impide leer",
    js: `const o = Object.freeze({a:1}); o.a = 2; console.log(o.a, Object.isFrozen(o))`,
    lua: `local o = J.Object.freeze(J.obj("a",1))
          J.escribe(o, "a", 2)
          console.log(J.prop(o,"a"), J.Object.isFrozen(o))`,
  },

  // ============================================================ arreglos
  {
    nombre: "longitud, acceso y huecos",
    js: `const a=[1,2,3];console.log(a.length, a[0], a[2], a[7], a["0"], a[-1]); a[10]=9; console.log(a.length, a[9], a[10])`,
    lua: `local a = J.arr(1,2,3)
          console.log(J.prop(a,"length"), J.at(a,0), J.at(a,2), J.at(a,7), J.at(a,"0"), J.at(a,-1))
          J.escribe(a, 10, 9)
          console.log(J.prop(a,"length"), J.at(a,9), J.at(a,10))`,
  },
  {
    nombre: "escribir length: crece y trunca",
    js: `const a=[1,2,3,4];a.length=2;console.log(a.length, String(a)); a.length=5; console.log(a.length, a[4], a[3])`,
    lua: `local a = J.arr(1,2,3,4)
          J.escribe(a, "length", 2)
          console.log(J.prop(a,"length"), J.str(a))
          J.escribe(a, "length", 5)
          console.log(J.prop(a,"length"), J.at(a,4), J.at(a,3))`,
  },
  {
    nombre: "push, pop, shift, unshift",
    js: `const a=[1,2];console.log(a.push(3,4), String(a)); console.log(a.pop(), a.shift(), String(a), a.unshift(9,8), a.length)`,
    lua: `local a = J.arr(1,2)
          console.log(a:push(3,4), J.str(a))
          console.log(a:pop(), a:shift(), J.str(a), a:unshift(9,8), J.prop(a,"length"))`,
  },
  {
    nombre: "map, filter, forEach, every, some",
    js: `const a=[1,2,3,4];console.log(a.map(x=>x*x).join(","), a.filter(x=>x%2===0).join(","),
a.every(x=>x>0), a.some(x=>x>3)); let s=""; a.forEach((x,i)=>{s+=i+x}); console.log(s)`,
    lua: `local a = J.arr(1,2,3,4)
          console.log(J.str(a:map(function(x) return J.mul(x,x) end):join(",")),
            J.str(a:filter(function(x) return J.strictEq(J.mod(x,2),0) end):join(",")),
            a:every(function(x) return J.mayor(x,0) end),
            a:some(function(x) return J.mayor(x,3) end))
          local s = ""
          a:forEach(function(x, i) s = J.add(s, J.str(J.add(i, x))) end)
          console.log(s)`,
  },
  {
    nombre: "reduce y reduceRight",
    js: `const a=["1","2","3"];console.log(a.reduce((x,y)=>x+y), a.reduce((x,y,i)=>x+"("+i+y+")","S"), a.reduceRight((x,y)=>x+y), [5].reduce((x,y)=>x+y))`,
    lua: `local a = J.arr("1","2","3")
          console.log(a:reduce(function(x,y) return J.add(x,y) end),
            a:reduce(function(x,y,i) return J.add(J.add(x, J.add("(", J.str(i))), J.str(y) .. ")") end, "S"),
            a:reduceRight(function(x,y) return J.add(x,y) end),
            J.arr(5):reduce(function(x,y) return J.add(x,y) end))`,
  },
  {
    nombre: "indexOf, lastIndexOf, includes, at",
    js: `const a=["x","y","x"];console.log(a.indexOf("x"), a.indexOf("z"), a.indexOf("x",1), a.lastIndexOf("x"), a.includes("y"), a.at(0), a.at(-1), a.at(-9))`,
    lua: `local a = J.arr("x","y","x")
          console.log(a:indexOf("x"), a:indexOf("z"), a:indexOf("x",1), a:lastIndexOf("x"),
            a:includes("y"), a:at(0), a:at(-1), a:at(-9))`,
  },
  {
    nombre: "slice y concat con arreglos y valores",
    js: `const a=[1,2,3];console.log(a.slice(1).join(","), a.slice(-2).join(","), a.slice(1,3).join(","), a.slice(0,0).length, [].concat([1,[2]],3).join("|"), a.join())`,
    lua: `local a = J.arr(1,2,3)
          console.log(J.str(a:slice(1):join(",")), J.str(a:slice(-2):join(",")),
            J.str(a:slice(1,3):join(",")), J.prop(a:slice(0,0),"length"),
            J.str(J.arr():concat(J.arr(1, J.arr(2)), 3):join("|")), J.str(a:join()))`,
  },
  {
    nombre: "splice devuelve lo quitado y mutating",
    js: `const a=[1,2,3,4,5];const q=a.splice(1,2,"x");console.log(q.join(","), a.join(","), a.length);
const b=[1,2,3]; console.log(b.splice(1).join("-"), String(b)); const c=[1,2]; c.splice(1,0,9,8); console.log(c.join(","))`,
    lua: `local a = J.arr(1,2,3,4,5)
          local q = a:splice(1,2,"x")
          console.log(J.str(q:join(",")), J.str(a:join(",")), J.prop(a,"length"))
          local b = J.arr(1,2,3)
          console.log(J.str(b:splice(1):join("-")), J.str(b))
          local c = J.arr(1,2)
          c:splice(1,0,9,8)
          console.log(J.str(c:join(",")))`,
  },
  {
    nombre: "join con separadores raros",
    js: `console.log([1,null,undefined,2].join("|"), [1,2].join(""), ["a"].join("x"), [[]].join(","), [1,[2,[3]]].join("-"))`,
    lua: `console.log(J.str(J.arr(1,J.NULO,nil,2):join("|")), J.str(J.arr(1,2):join("")),
      J.str(J.arr("a"):join("x")), J.str(J.arr(J.arr()):join(",")),
      J.str(J.arr(1, J.arr(2, J.arr(3))):join("-")))`,
  },
  {
    nombre: "sort por defecto es de cadenas y con comparador numérico",
    js: `console.log([10,1,2].join(), [10,1,2].sort().join(), [10,1,2].sort((a,b)=>a-b).join(), ["b","A","á"].sort().join(), [].sort().length)`,
    lua: `local function ns() return J.arr(10,1,2) end
          console.log(J.str(ns():join()), J.str(ns():sort():join()),
            J.str(ns():sort(function(a,b) return J.sub(a,b) end):join()),
            J.str(J.arr("b","A","á"):sort():join()), J.prop(J.arr():sort(),"length"))`,
  },
  {
    nombre: "sort es estable (como el de V8)",
    js: `const o=[{k:1,i:0},{k:0,i:1},{k:1,i:2},{k:0,i:3}];console.log(o.sort((a,b)=>a.k-b.k).map(x=>x.i).join(""))`,
    lua: `local o = J.arr(J.obj("k",1,"i",0), J.obj("k",0,"i",1), J.obj("k",1,"i",2), J.obj("k",0,"i",3))
          console.log(J.str(o:sort(function(a,b) return J.sub(J.prop(a,"k"), J.prop(b,"k")) end)
            :map(function(x) return J.prop(x,"i") end):join("")))`,
  },
  {
    nombre: "reverse, find, findIndex",
    js: `const a=[1,2,3];console.log(a.reverse().join(","), a.length, [1,2,3].find(x=>x>1), [1,2,3].find(x=>x>9), [1,2,3].findIndex(x=>x===2))`,
    lua: `local a = J.arr(1,2,3)
          console.log(J.str(a:reverse():join(",")), J.prop(a,"length"),
            J.arr(1,2,3):find(function(x) return J.mayor(x,1) end), J.arr(1,2,3):find(function(x) return J.mayor(x,9) end),
            J.arr(1,2,3):findIndex(function(x) return J.strictEq(x,2) end))`,
  },
  {
    nombre: "anidados: String, toString y JSON",
    js: `const a=[1,[2,[3]],"x"];console.log(String(a), a.toString(), JSON.stringify(a), a.length)`,
    lua: `local a = J.arr(1, J.arr(2, J.arr(3)), "x")
          console.log(J.str(a), (J.met(a,"toString"))(a), J.JSON.stringify(a), J.prop(a,"length"))`,
  },
  {
    nombre: "iterar con for-of y con J.it (índices desde 0)",
    js: `const a=["a","b","c"];let s=""; for (const x of a) s+=x; let t=""; a.forEach((x,i)=>{t+=i+x}); console.log(s,t)`,
    lua: `local a = J.arr("a","b","c")
          local s = ""
          for _, x in J.it(a) do s = J.add(s, x) end
          local t = ""
          a:forEach(function(x, i) t = J.add(t, J.str(J.add(i, x))) end)
          console.log(s, t)`,
  },
  {
    nombre: "arreglo vacío en operadores de JavaScript",
    js: `console.log([]+[], []+{}, ![], [0]==0, [1,2].length, [].length)`,
    lua: `console.log(J.add(J.arr(), J.arr()), J.add(J.arr(), J.obj()), not J.t(J.arr()),
      J.eq(J.arr(0), 0), J.prop(J.arr(1,2),"length"), J.prop(J.arr(),"length"))`,
  },
  {
    nombre: "propiedades extra en un arreglo",
    js: `const a=[1,2]; a.etiqueta="x"; a.longitudExtra=3; console.log(a.length, a.etiqueta, Object.keys(a).join(","), a.splice(0).length, a.etiqueta)`,
    lua: `local a = J.arr(1, 2)
J.escribe(a, "etiqueta", "x")
J.escribe(a, "longitudExtra", 3)
local ks = J.claves(a)
console.log(J.prop(a, "length"), J.prop(a, "etiqueta"), J.met(ks, "join")(ks, ","),
  J.prop(J.met(a, "splice")(a, 0), "length"), J.prop(a, "etiqueta"))`,
  },
  {
    nombre: "isArray e instanceof",
    js: `console.log(Array.isArray([]), Array.isArray({}), Array.isArray("x"), [1] instanceof Array, [] instanceof Object)`,
    lua: `console.log(J.esArreglo(J.arr()), J.esArreglo(J.obj()), J.esArreglo("x"),
      J.instanceOf(J.arr(1), J.Array), J.instanceOf(J.arr(), J.OBJETO))`,
  },
  {
    nombre: "fill, flat, flatMap, copyWithin",
    js: `console.log(new Array(3).fill(0).join(","), [1,[2,[3]]].flat().join(","), [1,[2,[3]]].flat(2).join(","),
[1,2].flatMap(x=>[x,-x]).join(","), [1,2,3,4,5].copyWithin(0,3).join(","), [0,0,0,0,0].fill("a",1,3).join(""))`,
    lua: `console.log(J.str(J.arr(0,0,0):fill(0):join(",")),
      J.str(J.arr(1, J.arr(2, J.arr(3))):flat():join(",")),
      J.str(J.arr(1, J.arr(2, J.arr(3))):flat(2):join(",")),
      J.str(J.arr(1,2):flatMap(function(x) return J.arr(x, J.neg(x)) end):join(",")),
      J.str(J.arr(1,2,3,4,5):copyWithin(0,3):join(",")),
      J.str(J.arr(0,0,0,0,0):fill("a",1,3):join("")))`,
  },
  {
    nombre: "keys, values, entries como iteradores",
    js: `const a=["x","y"];console.log([...a.keys()].join("-"), [...a.values()].join("-"), [...a.entries()].map(e=>e.join(":")).join("|"))`,
    lua: `local a = J.arr("x","y")
          console.log(J.str(a:keys():join("-")), J.str(a:values():join("-")),
            J.str(a:entries():map(function(e) return J.str(e:join(":")) end):join("|")))`,
  },
  {
    nombre: "spread en literal y en llamada",
    js: `const a=[1,2];const b=[...a,3];const c=Math.max(...a,9);console.log(String(b), c, [..."hél"].length)`,
    lua: `local a = J.arr(1,2)
          local b = J.arr(J.ext(a), 3)
          local c = J.Math.max(J.despl(a), 9)
          console.log(J.str(b), c, J.prop(J.iterador("hél"), "length"))`,
  },
  {
    nombre: "J.args da un arreglo con los envoltorios aplastados",
    js: `const f=(...xs)=>xs.join("-");console.log(f(1,...[2,3],4), [1,...[2,3],4].join(" "))`,
    lua: `local function f(...) local xs = J.args(...) return xs:join("-") end
          console.log(f(1, J.despl(J.arr(2,3)), 4),
            J.str(J.args(1, J.despl(J.arr(2,3)), 4):join(" ")))`,
  },
  {
    nombre: "toString(radix) de un doble grande (DoubleToRadixStringView)",
    js: `const n=12345678901234567000;
         console.log(n.toString(36), (1e21).toString(36), (255).toString(16), (1e18).toString(36), n % 36)`,
    lua: `local n = 12345678901234567000
          console.log(J.met(n, "toString")(n, 36), J.met(1e21, "toString")(1e21, 36),
            J.met(255, "toString")(255, 16), J.met(1e18, "toString")(1e18, 36), J.mod(n, 36))`,
  },
  {
    nombre: "JSON.stringify: space booleano se ignora, número indenta",
    js: `console.log(JSON.stringify([1,2], null, true), JSON.stringify([1,2], null, 0),
         JSON.stringify({a:1}, null, "--"))`,
    lua: `console.log(J.JSON.stringify(J.arr(1,2), nil, true), J.JSON.stringify(J.arr(1,2), nil, 0),
          J.JSON.stringify(J.obj("a", 1), nil, "--"))`,
  },
  {
    nombre: "menos cero de una expresión entera",
    js: `console.log(-(0), -(0 >> 0), -(1 - 1), -[].length, String(-(0>>0)), 1/(-(0>>0)))`,
    lua: `console.log(J.neg(0), J.neg(J.shr(0, 0)), J.neg(J.sub(1, 1)), J.neg(J.prop(J.arr(), "length")),
          J.str(J.neg(J.shr(0, 0))), J.div(1, J.neg(J.shr(0, 0))))`,
  },
  {
    nombre: "inspect: los vacíos se imprimen a cualquier profundidad",
    js: `console.log({a:{b:{c:{}}}}, {a:{b:{c:[]}}}, {a:{b:{c:{d:1}}}}, [[[[]]]])`,
    lua: `console.log(J.obj("a", J.obj("b", J.obj("c", J.obj()))),
          J.obj("a", J.obj("b", J.obj("c", J.arr()))),
          J.obj("a", J.obj("b", J.obj("c", J.obj("d", 1)))),
          J.arr(J.arr(J.arr(J.arr()))))`,
  },
  {
    nombre: "inspect: una clase con campos estáticos",
    js: `class K { static st = 9007199254740992; static ver(){ return 1 } }
         class Q { static ver(){} }
         console.log(K, Q)`,
    lua: `local K = J.clase(nil, function(self) end)
          J.nombraClase(K, "K")
          J.fuenteClase(K, "class K {...}")
          J.campoEstatico(K, "st", 9007199254740992)
          local Q = J.clase(nil, function(self) end)
          J.nombraClase(Q, "Q")
          J.fuenteClase(Q, "class Q {...}")
          console.log(K, Q)`,
  },
  {
    nombre: "TypeError de un valor no iterable: protocolo, ... final y ... con resto",
    js: `const o={};const f=(...a)=>0;
         const m=(d,fn)=>{try{fn();return "ok"}catch(e){return e.message}};
         console.log(m("a",()=>f(...o)), m("b",()=>f(...5)), m("c",()=>f(...o,1)), m("d",()=>[...o]))`,
    lua: `local o = J.obj()
          local f = function(...) return 0 end
          local m = function(d, fn) local ok, e = pcall(fn); if ok then return "ok" end return e.message end
          console.log(m("a", function() return f(J.argsMulti(J.despl(o, "o", "final"))) end),
            m("b", function() return f(J.argsMulti(J.despl(5, "5", "final"))) end),
            m("c", function() return f(J.argsMulti(J.despl(o, "o", "resto"), 1)) end),
            m("d", function() return J.arr(J.ext(o, "o")) end))`,
  },
  {
    nombre: "huecos: forEach, map y join los tratan distinto",
    js: `const a=[1,,2]; let n=0; a.forEach(()=>n++); console.log(n, a.map(x=>x===undefined?"U":"V").join(","), a.length)`,
    lua: `local a = J.arr(1)
          a[2] = 2
          local n = 0
          a:forEach(function() n = J.add(n, 1) end)
          console.log(n, J.str(a:map(function(x) if x == nil then return "U" else return "V" end end):join(",")),
            J.prop(a,"length"))`,
  }
];
