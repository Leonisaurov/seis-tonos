/**
 * Casos de `scripts/test-jsrt.mjs`: cada uno lleva el JavaScript que ejecuta
 * Node y el Lua que emitiría `src/jsToLua.ts` sobre el prelude `lua/jsrt.lua`.
 * El Lua usa `console.log` (el global que define el prelude), que es justamente
 * por donde sale el texto en la página traducida.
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
];
