/**
 * Prueba diferencial del traductor JavaScript → Lua.
 *
 * Por cada caso de `scripts/js-cases.mjs`:
 *   1. ejecuta el JavaScript con Node y guarda su salida;
 *   2. traduce a Lua (`parseJs` + `traducir`), antepone el prelude
 *      (`lua/jsrt.lua`, o el que diga `JSRT`), y lo corre con el binario de
 *      Lua 5.4 oficial;
 *   3. compara las dos salidas byte a byte.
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
const mostrar = process.argv.includes("--mostrar");
const filtro = process.argv.slice(2).find((a) => !a.startsWith("--"));

const { casos } = await import(path.join(raiz, "scripts", "js-cases.mjs"));
const { parseJs } = await import(path.join(raiz, "src", "jsParser.ts"));
const { traducir } = await import(path.join(raiz, "src", "jsToLua.ts"));

let prelude = "";
if (fs.existsSync(JSRT)) prelude = fs.readFileSync(JSRT, "utf8");
else console.log(`(aviso: no hay ${JSRT}; se usa el prelude de trabajo)`);

const temporal = fs.mkdtempSync(path.join(os.tmpdir(), "j2l-"));
fs.writeFileSync(path.join(temporal, "jsrt.lua"), prelude);

function correr(cmd, args) {
  const r = spawnSync(cmd, args, { encoding: "utf8", cwd: raiz, timeout: 30_000 });
  return {
    salida: (r.stdout ?? "") + (r.stderr ?? ""),
    limpio: ((r.stdout ?? "").trimEnd() + (r.status === 0 ? "" : `\n[código ${r.status}]`)).trim(),
    ok: r.status === 0,
  };
}

let pasan = 0;
let fallan = [];
let rechazosOk = 0;

for (const caso of casos) {
  if (filtro && !caso.nombre.toLowerCase().includes(filtro.toLowerCase())) continue;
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
  fs.writeFileSync(archivoLua, `dofile(${JSON.stringify(path.join(temporal, "jsrt.lua"))})\n` + traducido.lua);
  const esperado = correr("node", [archivoJs]);
  const obtenido = correr(LUA_BIN, [archivoLua]);
  if (esperado.limpio === obtenido.limpio) {
    pasan++;
    console.log(`  ✓ ${caso.nombre}`);
    continue;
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

console.log(`\n${pasan}/${casos.length} casos (${rechazosOk} rechazos comprobados)`);
if (fallan.length) {
  console.log("fallan:");
  for (const [n, motivo] of fallan) console.log(`  - ${n}: ${motivo}`);
}
fs.rmSync(temporal, { recursive: true, force: true });
process.exit(fallan.length ? 1 : 0);
