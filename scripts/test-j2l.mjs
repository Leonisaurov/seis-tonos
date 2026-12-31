/**
 * Prueba diferencial del traductor JavaScript → Lua.
 *
 * Por cada caso de `scripts/js-cases.mjs`:
 *   1. ejecuta el JavaScript con Node y guarda su salida;
 *   2. traduce a Lua (`parseJs` + `traducir`), antepone el prelude
 *      (`lua/jsrt.lua`, o el que diga `JSRT`), y lo corre con el binario de
 *      Lua 5.4 oficial;
 *   3. compara las dos salidas byte a byte, salvo `toleranciaULP` explícita por caso.
 *
 * Que se use el Lua de verdad (no `src/interp.ts`) es deliberado: prueba que el
 * generado es Lua estándar, legible y portable, no algo que sólo funciona en
 * nuestro intérprete.
 *
 *   node scripts/test-j2l.mjs            # todos los casos
 *   node scripts/test-j2l.mjs --mostrar  # imprime el Lua del caso que falla
 *   node scripts/test-j2l.mjs desestruc  # sólo los que coincidan con el nombre
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const LUA_BIN = process.env.LUA_BIN || `${process.env.HOME}/.cache/lua/lua-5.4.7/src/lua`;
const JSRT = process.env.JSRT || path.join(raiz, "lua", "jsrt.lua");
const JSRT_ASYNC = process.env.JSRT_ASYNC || path.join(raiz, "lua", "jsrt-async.lua");
const mostrar = process.argv.includes("--mostrar");
const filtro = process.argv.slice(2).find((a) => !a.startsWith("--"));

const { casos } = await import(path.join(raiz, "scripts", "js-cases.mjs"));
const { parseJs } = await import(path.join(raiz, "src", "jsParser.ts"));
const { traducir } = await import(path.join(raiz, "src", "jsToLua.ts"));
const { Interpreter } = await import(path.join(raiz, "src", "interpServer.ts"));
const { fromBytes } = await import(path.join(raiz, "src", "lexer.ts"));

let prelude = "";
if (fs.existsSync(JSRT)) prelude = fs.readFileSync(JSRT, "utf8");
else console.log(`(aviso: no hay ${JSRT}; se usa el prelude de trabajo)`);

const temporal = fs.mkdtempSync(path.join(os.tmpdir(), "j2l-"));
fs.writeFileSync(path.join(temporal, "jsrt.lua"), prelude);
const preludeAsync = fs.readFileSync(JSRT_ASYNC, "utf8");
fs.writeFileSync(path.join(temporal, "jsrt-async.lua"), preludeAsync);

function salidaNormalizada(stdout, status) {
  const salida = stdout ?? "";
  const sinTerminator = salida.endsWith("\r\n")
    ? salida.slice(0, -2)
    : salida.endsWith("\n") ? salida.slice(0, -1) : salida;
  return sinTerminator + (status === 0 ? "" : `\n[código ${status}]`);
}

if (salidaNormalizada("  valor  \r\n", 0) !== "  valor  " || salidaNormalizada("x\n\n", 0) !== "x\n" ||
    salidaNormalizada("x\r\ny\r\n", 0) !== "x\r\ny") {
  throw new Error("la normalización de J2L debe quitar un terminador final y conservar el resto de bytes");
}

function correr(cmd, args) {
  const r = spawnSync(cmd, args, { encoding: "utf8", cwd: raiz, timeout: 30_000 });
  return {
    salida: (r.stdout ?? "") + (r.stderr ?? ""),
    limpio: salidaNormalizada(r.stdout, r.status),
    ok: r.status === 0,
  };
}

const LINEA_NUMERICA = /^-?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
function ulps(a, b) {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  if (a === 0 || b === 0) return Object.is(a, b) ? 0n : null;
  if (Math.sign(a) !== Math.sign(b)) return null;
  const vista = new DataView(new ArrayBuffer(8));
  vista.setFloat64(0, Math.abs(a));
  const bitsA = vista.getBigUint64(0);
  vista.setFloat64(0, Math.abs(b));
  const bitsB = vista.getBigUint64(0);
  return bitsA > bitsB ? bitsA - bitsB : bitsB - bitsA;
}
if (ulps(-0, 0) !== null || ulps(-0, -0) !== 0n || ulps(1, 1 + 2 ** -52) !== 1n || ulps(1, 1 + 2 ** -51) !== 2n) {
  throw new Error("el comparador ULP confunde cero con signo o no reconoce el siguiente número IEEE-754");
}

let pasan = 0;
let fallan = [];
let rechazosOk = 0;
let asyncInterpOk = 0;
let toleradas = 0;
const seleccionados = casos.filter((caso) => !filtro || caso.nombre.toLowerCase().includes(filtro.toLowerCase()));
const toleranciasDeclaradas = casos.filter((caso) => caso.toleranciaULP !== undefined);
if (toleranciasDeclaradas.length !== 1 ||
    toleranciasDeclaradas[0].nombre !== "potencia no entera: redondeo de libm en 1 ULP" ||
    toleranciasDeclaradas[0].js !== "console.log(2.5 ** 2.5);" ||
    toleranciasDeclaradas[0].toleranciaULP !== 1) {
  throw new Error("solo se admite una tolerancia de exactamente 1 ULP para la potencia Math.pow declarada");
}

for (const caso of seleccionados) {
  let arbol, traducido;
  try {
    arbol = parseJs(caso.js);
  } catch (e) {
    if (caso.rechazo) {
      if (caso.rechazo.test(e.message)) {
        rechazosOk++;
        console.log(`  ✓ rechazo (analizador) ${caso.nombre}`);
        pasan++;
        continue;
      }
      fallan.push([caso.nombre, `rechazo esperado ${caso.rechazo}, el analizador dijo: ${e.message}`]);
      console.log(`  ✗ ${caso.nombre}: analizador falló donde no tocaba: ${e.message}`);
      continue;
    }
    fallan.push([caso.nombre, `analizador: ${e.message}`]);
    console.log(`  ✗ ${caso.nombre}: ${e.message}`);
    continue;
  }
  try {
    traducido = traducir(arbol);
  } catch (e) {
    if (caso.rechazo) {
      if (caso.rechazo.test(e.message)) {
        rechazosOk++;
        console.log(`  ✓ rechazo ${caso.nombre} — ${e.message}`);
        pasan++;
        continue;
      }
      fallan.push([caso.nombre, `rechazo esperado ${caso.rechazo}, llegó: ${e.message}`]);
      console.log(`  ✗ ${caso.nombre}: rechazo equivocado: ${e.message}`);
      continue;
    }
    fallan.push([caso.nombre, `traductor: ${e.message}`]);
    console.log(`  ✗ ${caso.nombre}: tradujo mal: ${e.message}`);
    if (mostrar) console.log(caso.js);
    continue;
  }
  if (caso.rechazo) {
    fallan.push([caso.nombre, `se esperaba rechazo ${caso.rechazo} y tradujo`]);
    console.log(`  ✗ ${caso.nombre}: debía negarse y no lo hizo`);
    continue;
  }
  const archivoJs = path.join(temporal, "caso.js");
  const archivoLua = path.join(temporal, "caso.lua");
  fs.writeFileSync(archivoJs, caso.js);
  // El prelude se carga con dofile: si se pegase delante, su `return J` final
  // dejaría el programa traducido después del último statement del chunk.
  const extensionAsync = traducido.requiereAsync ? `dofile(${JSON.stringify(path.join(temporal, "jsrt-async.lua"))})\n` : "";
  fs.writeFileSync(archivoLua, `dofile(${JSON.stringify(path.join(temporal, "jsrt.lua"))})\n` + extensionAsync + traducido.lua);
  const esperado = correr("node", [archivoJs]);
  const obtenido = correr(LUA_BIN, [archivoLua]);
  // La extensión async es un chunk separado también en el intérprete AST;
  // así su coroutine.yield no contamina el análisis de metamétodos síncronos.
  if (traducido.requiereAsync) {
    const I = new Interpreter();
    I.maxSteps = 40_000_000;
    I.maxMillis = 30_000;
    let estado = 0, detalle = "";
    try {
      I.loadChunk(prelude, "jsrt.lua");
      I.loadChunk(preludeAsync, "jsrt-async.lua");
      I.loadChunk(traducido.lua, "case.lua");
    } catch (error) { estado = 1; detalle = String(error?.message ?? error); }
    const observado = salidaNormalizada(fromBytes(I.out.join("")), estado);
    if (observado !== esperado.limpio) {
      fallan.push([caso.nombre, `intérprete AST async: esperado ${JSON.stringify(esperado.limpio)}, obtenido ${JSON.stringify(observado)} (${detalle})`]);
      console.log(`  ✗ ${caso.nombre}: difiere el intérprete AST async`);
      continue;
    }
    asyncInterpOk++;
  }
  if (esperado.limpio === obtenido.limpio) {
    pasan++;
    console.log(`  ✓ ${caso.nombre}`);
    continue;
  }
  if (caso.toleranciaULP === 1 && LINEA_NUMERICA.test(esperado.limpio) && LINEA_NUMERICA.test(obtenido.limpio)) {
    const distancia = ulps(Number(esperado.limpio), Number(obtenido.limpio));
    if (distancia === 1n) {
      pasan++;
      toleradas++;
      console.log(`  ✓ ${caso.nombre} (diferencia explícita de ${distancia} ULP)`);
      continue;
    }
  }
  console.log(`  ✗ ${caso.nombre}`);
  const e1 = esperado.salida.trim().split("\n");
  const o1 = obtenido.salida.trim().split("\n");
  for (let i = 0; i < Math.max(e1.length, o1.length); i++) {
    if (e1[i] !== o1[i]) {
      console.log(`      línea ${i + 1}`);
      console.log(`      node: ${JSON.stringify(e1[i])}`);
      console.log(`      lua : ${JSON.stringify(o1[i])}`);
      break;
    }
  }
  if (mostrar) {
    console.log("---- lua generado ----");
    console.log(traducido.lua);
    console.log("----------------------");
  }
  fallan.push([caso.nombre, "salida distinta"]);
}

const textoTolerancias = toleradas === 1 ? "1 tolerancia ULP declarada" : `${toleradas} tolerancias ULP declaradas`;
console.log(`\n${pasan}/${seleccionados.length} casos (${rechazosOk} rechazos comprobados, ${textoTolerancias}); ${asyncInterpOk} casos async también comprobados en intérprete AST`);
if (fallan.length) {
  console.log("fallan:");
  for (const [n, motivo] of fallan) console.log(`  - ${n}: ${motivo}`);
}
fs.rmSync(temporal, { recursive: true, force: true });
process.exit(fallan.length ? 1 : 0);
