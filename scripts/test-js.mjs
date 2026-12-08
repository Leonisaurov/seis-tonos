/**
 * Pruebas del traductor Lua → JavaScript.
 *
 * Cada caso de `scripts/lua-cases.mjs` se traduce a JS, se ejecuta en Node con
 * `LuaHost` (el mismo mundo de valores que carga la página) y se compara con
 * la salida del Lua 5.4 oficial. Un caso que el traductor rechaza cuenta como
 * `rechazado`, no como fallo, pero SÓLO si el caso declara la negativa con
 * `refuse`: un rechazo sin declarar es un fallo (si no, un traductor roto baja
 * el denominador y la suite sale verde sin haber probado nada).
 *
 * Uso: node scripts/test-js.mjs [--verbose]
 */

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { fromBytes } from "../src/lexer.ts";
import { transpile, EmitError } from "../src/emit.ts";
import { cases } from "./lua-cases.mjs";
import { NodeDynamicLuaHost } from "./lua-compiler.mjs";

const root = path.resolve(import.meta.dirname, "..");
const LUAC = process.env.LUA_BIN || `${process.env.HOME}/.cache/lua/lua-5.4.7/src/lua`;
const haveLua = fs.existsSync(LUAC);
const tmp = path.join(root, "test-results", "js");
const fixtures = Object.fromEntries(
  ["loadfile.lua", "dofile.lua"].map((name) => [
    `scripts/fixtures/${name}`,
    fs.readFileSync(path.join(root, "scripts", "fixtures", name), "utf8"),
  ]),
);
fs.rmSync(tmp, { recursive: true, force: true });
fs.mkdirSync(tmp, { recursive: true });

function runReference(source) {
  try {
    const out = execFileSync(LUAC, ["-"], {
      input: source,
      encoding: "utf8",
      // El binario nunca debe pasar de aqui: un bucle infinito en un caso mal
      // escrito no puede quedarse comiendose la CPU de la maquina.
      timeout: 5000,
      env: { ...process.env, LUA_INIT: "" },
    });
    return { ok: true, out };
  } catch (err) {
    const out = `${err.stdout ?? ""}`;
    return { ok: false, out, error: out || String(err.stderr ?? err.message) };
  }
}

let counter = 0;
async function runCompiled(source) {
  let js;
  try {
    js = transpile(source, { chunkName: "stdin", dynamicCompile: true });
  } catch (err) {
    if (err instanceof EmitError) return { refused: true, error: err.message };
    throw err;
  }
  const file = path.join(tmp, `case-${counter++}.mjs`);
  fs.writeFileSync(file, js);
  const host = new NodeDynamicLuaHost({ files: fixtures });
  host.maxSteps = 8_000_000;
  host.currentSource = "stdin";
  host.maxMillis = 5_000;
  const mod = await import(pathToFileURL(file).href);
  try {
    mod.main(host, []);
    return { ok: true, out: fromBytes(host.out.join("")) };
  } catch (err) {
    return {
      ok: false,
      out: fromBytes(host.out.join("")),
      error: fromBytes(host.out.join("")) + String(err?.message ?? err),
    };
  }
}

function matches(actual, expected) {
  if (expected instanceof RegExp) return expected.test(String(actual));
  return String(actual) === String(expected);
}

/** Las direcciones de memoria (`table: 0x55f...`) no coinciden entre procesos. */
function norm(text) {
  return String(text).replace(/0x[0-9a-f]+/gi, "0xADDR");
}

const verbose = process.argv.includes("--verbose");
const only = process.argv.find((a) => a.startsWith("--only="))?.slice(7);
const selected = only ? cases.filter((c) => c.name.includes(only)) : cases;

const results = [];
let failures = 0;
let refused = 0;
const reasons = new Map();

for (const c of selected) {
  const compiled = await runCompiled(c.source);
  let status = "pass";
  let detail = "";

  if (compiled.refused) {
    const key = compiled.error.replace(/^\s*/, "");
    reasons.set(key, (reasons.get(key) ?? 0) + 1);
    detail = compiled.error;
    if (c.refuse === undefined) {
      // Un rechazo sólo es correcto si el caso lo declara. Sin esta guarda, un
      // traductor que se rompe y se niega a traducir sale como "rechazado", el
      // denominador baja y la suite queda verde sin haber probado nada.
      status = "fail";
      detail = `rechazo inesperado (el caso no declara \`refuse\`): ${compiled.error}`;
    } else if (!c.refuse.test(compiled.error)) {
      status = "fail";
      detail = `rechazo distinto del declarado ${c.refuse}\n     obtenido ${compiled.error}`;
    } else {
      status = "refused";
      refused++;
    }
  } else if (c.refuse !== undefined) {
    status = "fail";
    detail = `se esperaba un rechazo (${c.refuse}) y el traductor lo tradujo`;
  } else if (c.expectJs !== undefined) {
    // Comparación fija para la salida del código traducido.
    if (!compiled.ok) {
      status = "fail";
      detail = `terminó con error: ${compiled.error}`;
    } else if (!matches(compiled.out, c.expectJs)) {
      status = "fail";
      detail = `esperado ${String(c.expectJs)}\n     obtenido ${JSON.stringify(compiled.out)}`;
    }
  } else if (!haveLua) {
    status = "skip";
    detail = "sin binario de Lua para comparar";
  } else {
    const ref = runReference(c.source);
    if (ref.ok !== compiled.ok) {
      status = "fail";
      detail = `referencia ok=${ref.ok}, traducido ok=${compiled.ok} :: ${compiled.error ?? ""}`;
    } else if (norm(ref.out) !== norm(compiled.out)) {
      status = "fail";
      detail = `esperado ${JSON.stringify(ref.out)}\n     obtenido ${JSON.stringify(compiled.out)}`;
    }
  }

  if (status === "fail") failures++;
  results.push({ name: c.name, status, detail });
}

const width = Math.min(58, Math.max(...results.map((r) => r.name.length)));
for (const r of results) {
  if (r.status === "pass" && !verbose) continue;
  const icon = r.status === "pass" ? "✓" : r.status === "refused" ? "•" : "✗";
  console.log(`  ${icon} ${r.name.padEnd(width)}${r.detail ? "  " + r.detail.split("\n")[0] : ""}`);
}

console.log("");
for (const [reason, count] of [...reasons].sort((a, b) => b[1] - a[1])) {
  console.log(`  · ${count}× ${reason}`);
}

const passed = results.filter((r) => r.status === "pass").length;
const attempted = results.length - refused;
console.log(
  `\n${passed}/${attempted} casos traducidos y con salida idéntica al Lua oficial` +
    ` (${refused} rechazados, ${failures} fallos)`,
);
if (failures) process.exit(1);
