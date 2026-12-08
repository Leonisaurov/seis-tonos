/**
 * Casos para el traductor JavaScript → Lua.
 *
 * Cada caso es un programa JavaScript completo que imprime cosas con
 * `console.log`. La prueba (`scripts/test-j2l.mjs`) ejecuta el JavaScript con
 * Node y el Lua traducido con el binario de Lua 5.4, y compara la salida
 * byte a byte, salvo el límite numérico explícito `toleranciaULP`.
 *
 * Los casos marcados `rechazo: /texto/` son los contrarios: se exige que el
 * traductor se niegue (y que el mensaje diga eso), porque no hay traducción
 * exacta. La única tolerancia es un ULP para la potencia no entera `Math.pow`,
 * cuyo redondeo difiere entre V8 y la libm de Lua 5.4.
 */

export const casos = [
  {
    nombre: "números: división, resto, potencia y 0.1 + 0.2",
    js: `
console.log(6 / 3, 7 / 2, 0.1 + 0.2, 7 % 3, 7 % -3, -7 % 3, 2 ** 10, 2 ** -1);
console.log(1e21, 1e-7, 0.5, -0, 1 / 0, -1 / 0, 0 / 0);
console.log(Number.MAX_SAFE_INTEGER, 2 ** 53, (2 ** 53) + 1);
console.log(parseInt("42px"), parseInt("0x1f"), parseFloat("3.5abc"), Number(" 12 "), Number(""), Number("abc"));
`,
  },
  {
    nombre: "potencia no entera: redondeo de libm en 1 ULP",
    js: `console.log(2.5 ** 2.5);`,
    toleranciaULP: 1,
  },
  { nombre: "verdad de JavaScript", js: `
const v = [0, -0, NaN, "", "hola", null, undefined, false, true, [], {}, [0]];
for (const x of v) console.log(JSON.stringify(x) + " -> " + (x ? "verdadero" : "falso"));
console.log(!0, !"", ![], !{}, !NaN);
` },
  {
    nombre: "más: suma con cadenas y arreglos",
    js: `
console.log("a" + 1, 1 + "a", 1 + 2 + "a", "a" + 1 + 2, 1 + 2 + 3);
console.log([] + {}, [1, 2] + "a", "x" + true, "x" + null, "x" + undefined);
console.log("5" * "3", "6" - "2", "5" / "2", -"3", +"" , +"42", +"abc");
`,
  },
  { nombre: "comparaciones de JavaScript", js: `
console.log("10" < "9", 10 < 9, "abc" < "abd", 2 <= 2, NaN < 1, NaN >= 1);
console.log("5" == 5, 0 == false, "" == false, null == undefined, [] == false);
console.log("5" === 5, 0 === false, NaN === NaN, [] === [], ({} === {}));
const a = [1, 2]; console.log(a === a, a == a);
` },
  { nombre: "cadenas con tildes y emojis", js: `
const s = "cantón 日本語 abc";
console.log(s.length, s.charAt(1), s[7], s.slice(7, 10), s.indexOf("世"), s.includes("ón"));
console.log(s.toUpperCase(), s.toLowerCase(), s.split(" ").length, s.split("")[3]);
console.log("àb".repeat(2), "x".padStart(4, "-"), "y".padEnd(4, "-"), "abc".at(-1));
console.log("a,b,,c".split(",").length, "uno dos".split(" ")[1], "".split("").length);
` },
  { nombre: "propiedad Unicode con nombre Lua válido", js: `
const objeto = { ñ: 42 };
console.log(objeto.ñ);
` },
  {
    nombre: "rechazo de emoji como identificador JavaScript",
    js: `const 😀 = 42; console.log(😀);`,
    rechazo: /carácter inesperado/,
  },
  {
    nombre: "rechazo de identificador astral no representable en Lua",
    js: `const 𐐀 = 42; console.log(𐐀);`,
    rechazo: /identificador.*Lua/,
  },
  { nombre: "arreglos: métodos básicos", js: `
const a = [3, 1, 2];
console.log(a.length, a[0], a[a.length - 1], a.at(-2));
a.push(9); console.log(a.join("-"), a.length);
console.log(a.map((x) => x * 2).join(","), a.filter((x) => x > 1).join(","));
console.log(a.indexOf(2), a.includes(9), a.slice(1, 3).join(","), a.slice(-2).join(","));
console.log(a.reduce((s, x) => s + x, 0), a.find((x) => x > 1), a.findIndex((x) => x > 1));
console.log([1, 2, 3].reverse().join(","), [].concat([1], 2).join(","));
const b = [1, 2, 3, 4, 5];
console.log(b.splice(1, 2).join(","), b.join(","), b);
` },
  { nombre: "ordenación: por defecto con cadenas y estable", js: `
console.log([10, 9, 1, 26].sort().join(","));
console.log([10, 9, 1].sort((x, y) => x - y).join(","));
const pares = [[1, "a"], [1, "b"], [0, "c"], [1, "d"]];
console.log(pares.sort((x, y) => x[0] - y[0]).map((p) => p[1]).join(""));
console.log(["b", "A", "a", "B"].sort().join(","));
` },
  { nombre: "objetos", js: `
const o = { a: 1, "clave con espacio": 2, 3: "tres", [1 + 1]: "dos" };
console.log(o.a, o["clave con espacio"], o[3], o["4"], Object.keys(o).join("|"));
o.nuevo = 5; delete o.a;
console.log(Object.keys(o).join("|"), "a" in o, "nuevo" in o, JSON.stringify(o));
const p = { x: 1, y: 2 }; const q = { ...p, y: 9 }; console.log(JSON.stringify(q));
console.log(Object.entries({ m: 1, n: 2 }).map((e) => e[0] + "=" + e[1]).join(","));
` },
  { nombre: "desestructuración", js: `
const [a, b, ...resto] = [1, 2, 3, 4];
console.log(a, b, resto.join("-"));
const { x, y = 7, ...otros } = { x: 1, z: 3, w: 4 };
console.log(x, y, JSON.stringify(otros));
function f({ p, q = 5 }, [r, s]) { console.log(p, q, r, s); }
f({ p: 1 }, [2, 3]);
const [[p1, p2] = [8, 9]] = [];
console.log(p1, p2);
` },
  { nombre: "spread con undefined borra el valor previo; TDZ en cabecera de for-in", js: `
const a = { x: 1, ...{ x: undefined } };
console.log(JSON.stringify(a), a.x);
const arr = [1, 2];
let visto = "";
for (const k in arr) visto += k;
console.log(visto);
try { for (const k in k) { } } catch (e) { console.log(e instanceof ReferenceError || e.name); }
` },
  { nombre: "método por propiedad: el receptor sólo va a quien lo espera", js: `
const x = 10;
const o = { x: 20, m() { return this.x + 1; } };
console.log(o.m());
const f = function (n) { return n * 2; };
const p = { g: f };
console.log(p.g(3));
const arr = [function (n) { return n + 1; }, (n) => n * 5];
console.log(arr[0](4), arr[1](6));
const q = { z: 1, h: function (a, b) { return a + b + this.z; } };
console.log(q.h(1, 2), x);
class K { constructor() { this.v = 3; } doble(n) { return n * this.v; } }
console.log(new K().doble(4));
console.log([1, 2, 3].map(function (v) { return v * 2; }).join(","), "abc".slice(1));
` },
  { nombre: "menos cero, base 36 grande y space de JSON", js: `
console.log(-(0 >> 0), String(-(1 - 1)), 1 / -(0 >> 0));
console.log((12345678901234567000).toString(36), (1e21).toString(36));
console.log(JSON.stringify([1, 2], null, true));
` },
  { nombre: "bucles, break y continue", js: `
let s = 0;
for (let i = 0; i < 10; i++) { if (i % 2 === 0) continue; s += i; }
console.log(s);
for (let i = 0; i < 5; i++) { for (let j = 0; j < 5; j++) { if (j === 2) break; s += j; } }
console.log(s);
let n = 0;
while (n < 3) { n++; if (n === 2) continue; console.log("mientras", n); }
do { console.log("una vez"); break; } while (true);
for (const v of ["a", "b"]) console.log("de", v);
for (let i = 0, j = 10; i < j; i += 2, j -= 2) console.log(i, j);
for (const k in { uno: 1, dos: 2 }) console.log("clave", k);
` },
  { nombre: "etiquetas", js: `
externo: for (let i = 0; i < 3; i++) {
  for (let j = 0; j < 3; j++) {
    if (j === 1) continue externo;
    if (i === 2) break externo;
    console.log(i, j);
  }
}
console.log("después");
` },
  { nombre: "switch con caída de caso", js: `
function nombre(v) {
  let salida = "";
  switch (v) {
    case 1:
      salida += "uno ";
    case 2:
      salida += "dos ";
      break;
    case 3:
      salida += "tres";
      break;
    default:
      salida += "otro";
  }
  return salida;
}
console.log(nombre(1) + "|"); console.log(nombre(2) + "|"); console.log(nombre(3) + "|"); console.log(nombre(9) + "|");
switch ("fin") { case "fin": console.log("llegó"); break; }
` },
  { nombre: "try / catch / finally", js: `
function divide(a, b) {
  try {
    if (b === 0) throw new Error("división por cero");
    return a / b;
  } catch (e) {
    console.log("capturado", e.message);
    return -1;
  } finally {
    console.log("siempre");
  }
}
console.log(divide(6, 3));
console.log(divide(6, 0));
try { throw { codigo: 7 }; } catch (e) { console.log("objeto", e.codigo); }
try { console.log("sin finally"); } catch (e) { console.log("no"); }
function conRetorno() { try { return "del try"; } finally { console.log("finally tras return"); } }
console.log(conRetorno());
function lanzaEnFinally() { try { return 1; } finally { throw "adios"; } }
try { console.log(lanzaEnFinally()); } catch (e) { console.log("se atravesó", e); }
` },
  { nombre: "funciones, closures y parámetros", js: `
function cuenta() {
  let n = 0;
  return function () { n += 1; return n; };
}
const c = cuenta();
console.log(c(), c(), c());
function conDefectos(a, b = a * 2, ...resto) { console.log(a, b, resto.join(",")); }
conDefectos(3); conDefectos(3, 4, 5, 6);
const doble = (x) => x * 2;
const suma = (x, y) => { return x + y; };
console.log(doble(4), suma(2, 3), [1, 2].map(doble).join(","));
function aplica(f, arr) { return arr.map(f); }
console.log(aplica((x) => x + 1, [1, 2, 3]).join(","));
console.log((function () { return "inmediata"; })());
const f = c;
console.log(typeof f, typeof doble, typeof "x", typeof 1, typeof {}, typeof null, typeof undefined);
` },
  { nombre: "clases", js: `
class Figura {
  constructor(lado) { this.lado = lado; this.perimetro = lado * 4; }
  area() { return this.lado * this.lado; }
  describe() { return this.perimetro + " / " + this.area(); }
}
class Rectangulo extends Figura {
  constructor(a, b) { super(a); this.b = b; }
  area() { return this.lado * this.b; }
}
const f = new Figura(3);
console.log(f.lado, f.perimetro, f.area(), f.describe());
const r = new Rectangulo(3, 4);
console.log(r.lado, r.b, r.area(), r instanceof Figura, r instanceof Rectangulo);
console.log(f instanceof Figura, 3 instanceof Figura, typeof f.area);
class ConCampos { x = 1; static contador = 5; dos() { return this.x + 1 } }
const k = new ConCampos();
console.log(k.x, k.dos(), ConCampos.contador);
` },
  { nombre: "mapas, sets y JSON", js: `
const m = new Map();
m.set("a", 1); m.set("b", 2);
console.log(m.size, m.get("a"), m.has("c"), JSON.stringify(Array.from(m.keys())));
const s = new Set([1, 2, 2, 3]);
console.log(s.size, Array.from(s).join(","));
console.log(JSON.stringify({ a: [1, { b: null }], c: "x" }));
const p = JSON.parse('{"k":[1,2],"n":null}');
console.log(p.k.join("+"), p.n, p.missing);
` },
  { nombre: "cadenas de utilidades", js: `
console.log(["a", "b"].join("+"), "a-b-c".split("-").map((x) => x.toUpperCase()).join(""));
console.log("  recorta  ".trim() + "|", "abc".replace("b", "X"), "aaa".replaceAll("a", "b"));
console.log("hola".padEnd(8, "."), "5".repeat(3), "ABC".slice(1), "ABC".substring(1, 2), "ABC".substr(1, 2));
const lista = [1, 2, 3];
console.log(lista.map((x, i) => i + ":" + x).join(","));
console.log([...lista, 4].join(","), lista.length);
` },
  { nombre: "coerción y equality raros", js: `
console.log([] + 1, [1] + 1, [1, 2] + 1);
console.log({} + "", [] == ![]);
console.log(1 < 2 < 3, 3 > 2 > 1);
console.log("" + {} , true + true);
` },
  { nombre: "recursión y closures en bucle", js: `
function fib(n) { return n < 2 ? n : fib(n - 1) + fib(n - 2); }
console.log(fib(12));
const fs = [];
for (let i = 0; i < 3; i++) fs.push(function () { return i * 10; });
console.log(fs.map((f) => f()).join(","));
var g = [];
for (var j = 0; j < 3; j++) g.push(function () { return j; });
console.log(g.map((f) => f()).join(","));
` },
  { nombre: "un proyecto pequeño: tabla de tonos", js: `
const tonos = [
  { nombre: "yin1", contorno: [5, 5], ejemplo: "詩" },
  { nombre: "sin1", contorno: [5, 3], ejemplo: "試" },
  { nombre: "don3", contorno: [3, 3], ejemplo: "事" },
  { nombre: "ngoi5", contorno: [2, 3], ejemplo: "五" },
  { nombre: "soeng6", contorno: [2, 1], ejemplo: "six" },
  { nombre: "heoi2", contorno: [2, 5], ejemplo: "喜" },
];
function resumen(lista) {
  return lista
    .map((t) => t.nombre + " " + t.contorno.map((n) => String(n)).join("-"))
    .join(", ");
}
console.log(resumen(tonos));
const porInicio = {};
for (const t of tonos) {
  const i = t.contorno[0];
  if (!porInicio[i]) porInicio[i] = [];
  porInicio[i].push(t.nombre);
}
console.log(Object.keys(porInicio).map((k) => k + ":" + porInicio[k].length).join(" "));
class Contorno {
  constructor(t) { this.puntos = t.contorno.slice(); this.nombre = t.nombre; }
  sube() { return this.puntos[this.puntos.length - 1] > this.puntos[0]; }
}
console.log(tonos.map((t) => new Contorno(t)).filter((c) => c.sube()).map((c) => c.nombre).join(","));
` },
  // ------------------------------------------------------------ rechazos
  {
    nombre: "ASI con U+2028 y U+2029: son saltos de línea, como \\n",
    js: "let a = 1\u2028let b = 2\nlet c = 3\u2029let d = 4\nconsole.log(a + b + c + d)\nconst f = () => 1\u2028console.log(f())",
  },
  { nombre: "rechazo: async", js: `async function f() { await g(); }`, rechazo: /async/ },
  { nombre: "rechazo: await", js: `const x = await f();`, rechazo: /await/ },
  { nombre: "rechazo: regex", js: `const r = /abc/gi;`, rechazo: /expresión regular/ },
  { nombre: "rechazo: generator", js: `function* g() { yield 1 }`, rechazo: /function\*/ },
  { nombre: "rechazo: import", js: `import { x } from "y.js";`, rechazo: /import/ },
  { nombre: "rechazo: export", js: `export const a = 1;`, rechazo: /export/ },
  { nombre: "rechazo: this suelto", js: `function f() { return this.x; }`, rechazo: /this/ },
  { nombre: "rechazo: arguments", js: `function f() { return arguments.length; }`, rechazo: /arguments/ },
  { nombre: "rechazo: getter de objeto", js: `const o = { get x() { return 1 } };`, rechazo: /accesor/ },
  { nombre: "rechazo: break dentro de try", js: `for (;;) { try { break; } finally { } }`, rechazo: /try/ },
  { nombre: "rechazo: tagged template", js: "const x = t`abc`;", rechazo: /plantilla etiquetada/ },
  { nombre: "rechazo: with", js: `with (o) { x = 1 }`, rechazo: /./ },
];