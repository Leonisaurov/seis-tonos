/**
 * Pruebas diferenciales: ejecuta cada fragmento con el Lua 5.4 oficial y con
 * nuestro intérprete, y compara la salida exacta.
 *
 * Uso: node scripts/test-lua.mjs [--update]
 * Escribe test-results/junit.xml con el detalle de cada caso.
 */

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { Interpreter, LuaError } from "../src/interpServer.ts";
import { fromBytes } from "../src/lexer.ts";
import { cases } from "./lua-cases.mjs";

const root = path.resolve(import.meta.dirname, "..");
const LUAC = process.env.LUA_BIN || `${process.env.HOME}/.cache/lua/lua-5.4.7/src/lua`;
const haveLua = fs.existsSync(LUAC);
const fixtures = Object.fromEntries(
  ["loadfile.lua", "dofile.lua"].map((name) => [
    `scripts/fixtures/${name}`,
    fs.readFileSync(path.join(root, "scripts", "fixtures", name), "utf8"),
  ]),
);

function runReference(source) {
  try {
    const out = execFileSync(LUAC, ["-"], {
      input: source,
      encoding: "utf8",
      timeout: 20000,
      env: { ...process.env, LUA_INIT: "" },
    });
    return { ok: true, out };
  } catch (err) {
    const out = `${err.stdout ?? ""}`;
    return { ok: false, out, error: out || String(err.stderr ?? err.message) };
  }
}

function runOurs(source) {
  const I = new Interpreter({ files: fixtures });
  I.maxSteps = 8_000_000;
  try {
    I.loadChunk(source, "stdin");
    return { ok: true, out: fromBytes(I.out.join("")) };
  } catch (err) {
    const message = err instanceof LuaError ? err.message : String(err?.message ?? err);
    return { ok: false, out: fromBytes(I.out.join("")), error: fromBytes(I.out.join("")) + message };
  }
}

const only = process.argv.find((a) => a.startsWith("--only="))?.slice(7);
const selected = only ? cases.filter((c) => c.name.includes(only)) : cases;

const results = [];
let failures = 0;

/**
 * `skip` reserva los casos cuya salida no es una comparación útil del walk-AST:
 * límites de profundidad/pasos, celdas reentradas, comprobaciones del emisor o
 * errores de compilación que se verifican en la suite JS. El motivo concreto
 * está junto a cada caso; `node scripts/test-js.mjs` ejecuta todos.
 */
for (const c of selected) {
  if (c.skip) {
    results.push({ name: c.name, status: "skip", detail: "exclusión documentada del walk-AST", source: c.source });
    continue;
  }
  const ours = runOurs(c.source);
  let status = "pass";
  let detail = "";

  if (c.expect !== undefined) {
    // Caso con salida esperada fija: no depende del Lua del sistema.
    const expected = c.expect;
    const actual = c.expectError ? ours.error ?? "" : ours.out;
    const word = c.expectError ? "error" : "out";
    void word;
    if ((c.expectError ? ours.ok : !ours.ok)) {
      status = "fail";
      detail = c.expectError
        ? `se esperaba un error y terminó bien`
        : `se esperaba éxito y falló: ${ours.error}`;
    } else if (!matchShape(actual, expected)) {
      status = "fail";
      detail = `esperado ${JSON.stringify(expected)}\n     obtenido ${JSON.stringify(actual)}`;
    }
  } else if (!haveLua) {
    status = "skip";
    detail = "sin binario de Lua para comparar";
  } else {
    const ref = runReference(c.source);
    if (!c.compareError) {
      if (ref.ok !== ours.ok) {
        status = "fail";
        detail = `referencia ok=${ref.ok}, nuestro ok=${ours.ok}`;
      } else if (ref.out !== ours.out) {
        status = "fail";
        detail = `esperado ${JSON.stringify(ref.out)}\n     obtenido ${JSON.stringify(ours.out)}`;
      }
    } else {
      // Solo importa que ambos fallen.
      if (ref.ok !== ours.ok) {
        status = "fail";
        detail = `referencia ok=${ref.ok}, nuestro ok=${ours.ok}`;
      }
    }
  }

  if (status === "fail") failures++;
  results.push({ name: c.name, status, detail, source: c.source });
}

function matchShape(actual, expected) {
  if (typeof expected === "function") return !!expected(actual);
  if (expected instanceof RegExp) return expected.test(actual);
  return actual === expected;
}

// ------------------------------------------------------------------ informe

const width = Math.min(60, Math.max(...results.map((r) => r.name.length)));
for (const r of results) {
  const icon = r.status === "pass" ? "✓" : r.status === "skip" ? "•" : "✗";
  console.log(`  ${icon} ${r.name.padEnd(width)}${r.detail ? "  " + r.detail.split("\n")[0] : ""}`);
}

const outDir = path.join(root, "test-results");
fs.mkdirSync(outDir, { recursive: true });
const esc = (s) => String(s).replace(/[<&"]/g, (c) => ({ "<": "&lt;", "&": "&amp;", '"': "&quot;" }[c]));
const skipped = results.filter((r) => r.status === "skip").length;
const xml = `<?xml version="1.0" encoding="UTF-8"?>
<testsuite name="lua-5.4" tests="${results.length}" failures="${failures}" skipped="${skipped}">
${results
  .map(
    (r) =>
      `  <testcase name="${esc(r.name)}" classname="lua">` +
      (r.status === "fail"
        ? `<failure message="${esc(r.detail)}">${esc(r.source)}</failure>`
        : r.status === "skip"
          ? `<skipped message="${esc(r.detail)}"/>`
          : "") +
      `</testcase>`,
  )
  .join("\n")}
</testsuite>
`;
fs.writeFileSync(path.join(outDir, "junit.xml"), xml);

console.log(
  `\n${results.length - failures - skipped}/${results.length} pruebas correctas` +
    (skipped ? `, ${skipped} omitidas` : "") +
    (failures ? `, ${failures} fallos` : ""),
);
if (failures) process.exit(1);
