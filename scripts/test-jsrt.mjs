/**
 * Pruebas diferenciales del prelude `lua/jsrt.lua`.
 *
 * Cada caso lleva el JavaScript equivalente (que ejecuta Node) y el Lua que
 * produce el traductor JS → Lua (que ejecuta el binario oficial de Lua 5.4 con
 * el prelude concatenado, y de pasada `src/interp.ts`). Se compara la salida
 * **byte a byte**.
 *
 * Un caso marcado `limite` es conocido divergente: si falla se cuenta como
 * límite (y se lista en el informe); si pasa, se avisa igualmente (`pass-limite-
 * superado`) porque la divergencia anotada ya no muerde en esa afirmación, aunque
 * el `limite` siga describiendo el contrato (así quedan, por ejemplo, los casos
 * que documentan que `null` y `undefined` comparten `nil` en el modelo).
 *
 * Un caso marcado `pendiente` es trabajo sin hacer: se informa pero no corta la
 * suite. Desde la barrida de 2026-12 no queda ninguno (los 44 que había
 * acabaron verdes, anotados como límite o borrados por duplicar `test-j2l`); si
 * alguien vuelve a marcar uno, que diga en el caso **por qué** falta.
 *
 * Uso: node scripts/test-jsrt.mjs [--verbose] [--solo=texto]
 */

import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { cases } from "./jsrt-cases.mjs";

const root = path.resolve(import.meta.dirname, "..");
const LUAC = process.env.LUA_BIN || `${process.env.HOME}/.cache/lua/lua-5.4.7/src/lua`;
const prelude = fs.readFileSync(path.join(root, "lua", "jsrt.lua"), "utf8");
const tmp = path.join(root, "test-results", "jsrt");
fs.rmSync(tmp, { recursive: true, force: true });
fs.mkdirSync(tmp, { recursive: true });

const verbose = process.argv.includes("--verbose");
const solo = process.argv.find((a) => a.startsWith("--solo="))?.slice(7);

/** Ejecuta Lua (prelude + cuerpo del caso) con el binario oficial. */
function runLua(cuerpo, nombre) {
  const src = `${prelude}\n${cuerpo}\n`;
  const file = path.join(tmp, `${nombre}.lua`);
  fs.writeFileSync(file, src);
  try {
    const out = execFileSync(LUAC, [file], {
      encoding: "utf8",
      timeout: 30000,
      env: { ...process.env, LUA_INIT: "" },
      cwd: root,
    });
    return { ok: true, out };
  } catch (err) {
    return {
      ok: false,
      out: `${err.stdout ?? ""}`,
      error: `${err.stderr ?? err.message}`,
    };
  }
}

/** Ejecuta el JavaScript de referencia con Node. */
function runNode(codigo) {
  const r = spawnSync(process.execPath, ["-e", codigo], {
    encoding: "utf8",
    timeout: 30000,
  });
  const sal = `${r.stdout ?? ""}`;
  if (r.status !== 0) {
    return { ok: false, out: sal, error: `${r.stderr ?? ""}` };
  }
  return { ok: true, out: sal };
}

/** Segunda pasada: el intérprete del proyecto, sobre el mismo prelude. */
let interp = null;
async function runInterp(cuerpo) {
  const { Interpreter } = await import(
    pathToFileURL(path.join(root, "src", "interpServer.ts")).href
  );
  const { fromBytes } = await import(
    pathToFileURL(path.join(root, "src", "lexer.ts")).href
  );
  const I = new Interpreter();
  I.maxSteps = 40_000_000;
  I.maxMillis = 30_000;
  try {
    I.loadChunk(`${prelude}\n${cuerpo}\n`, "stdin");
    return { ok: true, out: fromBytes(I.out.join("")) };
  } catch (err) {
    return {
      ok: false,
      out: fromBytes(I.out.join("")),
      error: fromBytes(I.out.join("")) + String(err?.message ?? err),
    };
  }
}

function normaliza(s) {
  return (s || "").replace(/^stdin:\d+: /gm, "").replace(/^.*?:\d+: /gm, "");
}

const resultados = [];
let aprobados = 0;
let limites = 0;
let fallos = 0;
let motores = 0;
let pendientes = 0;

const seleccion = solo ? cases.filter((c) => c.nombre.includes(solo)) : cases;

for (const c of seleccion) {
  let js;
  try {
    js = runNode(c.js);
  } catch (e) {
    resultados.push({ nombre: c.nombre, estado: "error", detalle: "node no arrancó: " + String(e.message).slice(0, 200) });
    continue;
  }
  const lua = runLua(c.lua, `caso-${resultados.length}`);
  const esperado = (c.esperado ?? js.out) ?? "";
  const obtenido = lua.ok ? lua.out : normaliza(lua.error || lua.out);
  const refer = js.ok ? esperado : normaliza(js.error || js.out);

  let estado = "pass";
  let detalle = "";
  if (obtenido !== refer) {
    if (c.limite) {
      estado = "limite";
      detalle = `esperado ${JSON.stringify(refer)}\n     obtenido ${JSON.stringify(obtenido)}`;
    } else {
      estado = "fail";
      detalle = `esperado ${JSON.stringify(refer)}\n     obtenido ${JSON.stringify(obtenido)}`;
    }
  } else if (c.limite) {
    estado = "pass-limite-superado";
    detalle = c.limite;
  }

  // El prelude es Lua puro: los dos motores tienen que dar lo mismo.
  let interpOut = null;
  if (interp !== false) {
    const r = await runInterp(c.lua);
    interpOut = r.ok ? r.out : normaliza(r.error || r.out);
    if (interpOut !== (lua.ok ? lua.out : normaliza(lua.error || lua.out))) {
      estado = estado === "fail" ? "fail" : "motores";
      detalle += `\n  interp: ${JSON.stringify(interpOut)}`;
    }
  }

  if (c.pendiente && estado !== "pass" && estado !== "pass-limite-superado"
      && estado !== "limite") {
    // caso aún no verificado: se informa, no corta
    estado = "pendiente";
    pendientes++;
  } else if (estado === "pass" || estado === "pass-limite-superado") aprobados++;
  else if (estado === "limite") limites++;
  else if (estado === "motores") motores++;
  else if (estado === "fail") fallos++;

  resultados.push({ nombre: c.nombre, estado, detalle, js: refer, lua: obtenido });
  if (verbose && (estado !== "pass" || c.limite)) {
    console.log(`${estado.padEnd(10)} ${c.nombre}${detalle ? `\n${detalle}` : ""}`);
  }
}

const resumen = {
  total: seleccion.length,
  aprobados,
  limites,
  pendientes,
  motores,
  fallos,
};

fs.writeFileSync(
  path.join(root, "test-results", "jsrt.md"),
  [
    "# Pruebas del prelude JavaScript (`lua/jsrt.lua`)",
    "",
    "Se ejecuta cada caso con el Lua 5.4 oficial y con Node, y se compara la",
    "salida byte a byte. Cada caso pasa además por `src/interp.ts`: el prelude es",
    "Lua puro, así que los dos motores deben dar exactamente lo mismo.",
    "",
    `· casos: ${resumen.total}`,
    `· en verde: ${resumen.aprobados}`,
    `· límites conocidos (divergencia admitida): ${resumen.limites}`,
    `· desacuerdos entre motores: ${resumen.motores}`,
    `· fallos: ${resumen.fallos}`,
    "",
    ...resultados
      .filter((r) => r.estado !== "pass")
      .map((r) => `## ${r.estado}: ${r.nombre}\n\n\`\`\`diff\n${r.detalle}\n\`\`\`\n`),
  ].join("\n"),
);

for (const r of resultados) {
  if (r.estado !== "pass") {
    console.log(`${r.estado.padEnd(10)} ${r.nombre}`);
  }
}
console.log(
  `\n${resumen.total} casos · ${resumen.aprobados} en verde · ` +
    `${resumen.limites} límites · ${resumen.pendientes} pendientes · ` +
    `${resumen.motores} desacuerdos de motor · ${resumen.fallos} fallos`,
);
if (resumen.fallos > 0 || resumen.motores > 0) {
  console.log("detalle en test-results/jsrt.md");
  process.exitCode = 1;
}
void interp;
