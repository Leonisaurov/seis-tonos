/**
 * Fuzzador diferencial del camino JavaScript → Lua.
 *
 * Genera programas JS aleatorios con semilla (`scripts/fuzz-gen.mjs`), los
 * ejecuta con Node, los traduce con `src/jsToLua.ts`, ejecuta el Lua sobre el
 * prelude `lua/jsrt.lua` con el binario de Lua 5.4 oficial, y compara la salida
 * **byte a byte**. Lo que no coincide es un bug del traductor o del prelude.
 *
 *   node scripts/fuzz-j2l.mjs --seed=1234 --n=500
 *   node scripts/fuzz-j2l.mjs --seed=77 --n=40 --min=8 --top=6
 *   node scripts/fuzz-j2l.mjs --prueba              # lote corto de CI
 *
 * Todo hijo (traducción, Node, Lua) lleva timeout; el conductor también, porque
 * el minimizador es lo único que repite ejecuciones y sin presupuesto se iría
 * tras un programa que no deja de divergir.
 *
 * Cada fallo se minimiza con delta-debugging y se agrupa por firma, para que el
 * informe hable de *bugs* y no de quinientos programas que tropezaron con el
 * mismo. El informe (con semilla, índice, programa original y programa mínimo, y
 * qué imprime Node frente a Lua) va a `test-results/fuzz-j2l.md`.
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { generar, FAMILIAS } from "./fuzz-gen.mjs";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function opciones(argv) {
  const sal = {};
  for (const a of argv) {
    const m = /^--([^=]+)(?:=(.*))?$/.exec(a);
    if (!m) continue;
    sal[m[1]] = m[2] === undefined ? true : m[2];
  }
  return sal;
}

const op = opciones(process.argv.slice(2));
const SEMILLA = Number(op.seed ?? op.semilla ?? 1234) >>> 0;
const N = Number(op.n ?? (op.prueba ? 40 : 300));
const JOBS = Math.max(1, Number(op.jobs ?? 4));
const MINIMIZAR = op["sin-minimizar"] ? false : true;
const MAX_MIN = Number(op.min ?? (op.prueba ? 6 : 24));
const TOP = Number(op.top ?? 10);
const PRESUPUESTO = Number(op.presupuesto ?? 40);
const LUA_BIN = process.env.LUA_BIN || path.join(os.homedir(), ".cache/lua/lua-5.4.7/src/lua");
const JSRT = process.env.JSRT || path.join(raiz, "lua", "jsrt.lua");
const SALIDA = op.out ?? path.join(raiz, "test-results", "fuzz-j2l.md");
const FAMILIAS_PEDIDAS = op.familias ? String(op.familias).split(",").filter((f) => FAMILIAS.includes(f)) : FAMILIAS;
const RANGO = String(op.sentencias ?? "7-16").split("-").map(Number);

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fuzzj2l-"));
fs.copyFileSync(JSRT, path.join(dir, "jsrt.lua"));
const jsrt = path.join(dir, "jsrt.lua");

// --------------------------------------------------------------- ejecución

/** @returns {Promise<object>} el JSON que imprime `scripts/fuzz-run.mjs` */
function lanzar(indice, archivoJs, min) {
  const args = [
    path.join(raiz, "scripts", "fuzz-run.mjs"),
    `--js=${archivoJs}`,
    `--jsrt=${jsrt}`,
    `--etiqueta=${indice}`,
    `--presupuesto=${PRESUPUESTO}`,
    `--lua-bin=${LUA_BIN}`,
  ];
  if (min) args.push("--minimizar");
  return new Promise((resolver) => {
    const hijo = spawn(process.execPath, args, { cwd: raiz });
    let fuera = "";
    let err = "";
    const mata = setTimeout(() => {
      hijo.kill("SIGKILL");
    }, PRESUPUESTO * 1000);
    hijo.stdout.on("data", (d) => (fuera += d));
    hijo.stderr.on("data", (d) => (err += d));
    hijo.on("close", (codigo) => {
      clearTimeout(mata);
      const m = /^::FZ::(.*)$/m.exec(fuera);
      if (!m) {
        resolver({ tipo: "hijo-murió", indice, nota: `código ${codigo} ${err.slice(0, 200)}` });
        return;
      }
      try {
        resolver({ ...JSON.parse(m[1]), indice });
      } catch (e) {
        resolver({ tipo: "hijo-murió", indice, nota: `JSON ilegible: ${e.message}` });
      }
    });
    hijo.on("error", (e) => {
      clearTimeout(mata);
      resolver({ tipo: "hijo-murió", indice, nota: String(e.message) });
    });
  });
}

/** Cola simple de `JOBS` procesos. */
async function charco(tareas, jobs) {
  const resultados = new Array(tareas.length);
  let siguiente = 0;
  async function worker() {
    for (;;) {
      const i = siguiente++;
      if (i >= tareas.length) return;
      resultados[i] = await tareas[i]();
    }
  }
  await Promise.all(Array.from({ length: Math.min(jobs, tareas.length) }, worker));
  return resultados;
}

// ------------------------------------------------------------- firma de bug

/**
 * La firma la calcula el hijo (`scripts/fuzz-run.mjs`), que es quien tiene las
 * dos salidas a mano; el conductor sólo agrupa por ella.
 */
function firma(r) {
  return r.sena ?? `${r.tipo}|${String(r.nota ?? "").slice(0, 90)}`;
}

/** Los cuatro límites escritos en AGENTS.md, para no volver a contarlos como hallazgo. */
const CONOCIDOS = [
  [/\\u[0-9a-f]{5,6}|[\u{10000}-\u{10FFFF}]/u, "carácter astral (límite escrito: el prelude mide puntos de código)"],
  [/J\.despl/, "`J.despl` no expande en la llamada (límite escrito n.º 3)"],
  [/f\.(doble|metodo)|:\w+\(/, "propiedades sobre funciones sin enlatar (límite escrito n.º 4)"],
];

function esConocido(r) {
  const texto = `${r.minimizado ?? ""}\n${r.nota ?? ""}`;
  for (const [re, por] of CONOCIDOS) if (re.test(texto)) return por;
  return null;
}

// ------------------------------------------------------------------ informe

function bloque(title, txt) {
  return `### ${title}\n\n\`\`\`js\n${String(txt).replace(/\n+$/, "")}\n\`\`\`\n`;
}

function escribirInforme(lineas, grupos, contadores, ms) {
  const total = lineas.length;
  const partes = [];
  partes.push(`# Fuzzador JS → Lua\n`);
  partes.push(
    `Generado con \`node scripts/fuzz-j2l.mjs --seed=${SEMILLA} --n=${N}${MINIMIZAR ? "" : " --sin-minimizar"}\`.\n` +
      `Programas: **${total}** · fallos: **${contadores.fallos}** · divergencias minimizadas: **${grupos.length}** · tiempo: ${(ms / 1000).toFixed(1)} s\n`,
  );
  partes.push(`| categoría | programas |\n| --- | --- |\n` + Object.entries(contadores.porTipo).sort((a, b) => b[1] - a[1]).map(([k, v]) => `| ${k} | ${v} |`).join("\n") + "\n");
  if (!grupos.length) {
    partes.push("\nSin divergencias nuevas en este lote.\n");
  }
  for (const g of grupos.slice(0, TOP)) {
    partes.push(`\n---\n\n## ${g.titulo} — ${g.ejemplos.length} programa(s)\n`);
    if (g.conocido) partes.push(`\n*Coincide con un límite ya escrito: ${g.conocido}*\n`);
    const e = g.mejor;
    partes.push(`\n- semilla \`${SEMILLA}\`, índice \`${e.indice}\`, categoría \`${e.tipo}\``);
    if (e.nota) partes.push(`- nota: \`${String(e.nota).replace(/\n/g, " ").slice(0, 200)}\``);
    partes.push("");
    if (e.minimizado) partes.push(bloque(`minimizado (${e.evals ?? "?"} candidaturas)`, e.minimizado));
    partes.push(bloque("programa original", e.js));
    if (e.nodeMin || e.node) {
      partes.push(`\nNode imprime:\n\n\`\`\`\n${recortaParaInforme(e.nodeMin || e.node)}\n\`\`\`\n`);
      partes.push(`Lua imprime:\n\n\`\`\`\n${recortaParaInforme(e.luaMin ?? e.lua)}\n\`\`\`\n`);
    }
    if (e.luaTraducido) partes.push(`<details><summary>Lua traducido del minimizado</summary>\n\n\`\`\`lua\n${recortaParaInforme(e.luaTraducido)}\n\`\`\`\n\n</details>\n`);
    if (g.ejemplos.length > 1) {
      partes.push(`\nOtros índices del mismo bug: ${g.ejemplos.slice(1).map((x) => x.indice).join(", ")}\n`);
    }
  }
  fs.mkdirSync(path.dirname(SALIDA), { recursive: true });
  fs.writeFileSync(SALIDA, partes.join("\n"));
  return partes;
}

function recortaParaInforme(s) {
  const t = String(s ?? "");
  return t.length > 3000 ? t.slice(0, 3000) + "\n…[recortado]" : t;
}

// ---------------------------------------------------------------------- main

console.log(`fuzz-j2l: semilla ${SEMILLA}, ${N} programas, ${JOBS} en paralelo, minimizar ${MINIMIZAR ? "sí" : "no"}`);
if (!fs.existsSync(LUA_BIN)) {
  console.error(`no hay binario de Lua en ${LUA_BIN} (LUA_BIN=/usr/bin/lua5.4 si no)`);
  process.exit(2);
}
const inicio = Date.now();

// 1) generar y ejecutar
const sentencias = [];
for (let i = 0; i < N; i++) {
  const js = generar(SEMILLA, i, {
    sentencias: [RANGO[0] ?? 7, RANGO[1] ?? 16],
    familias: FAMILIAS_PEDIDAS,
    asi: op.asi === undefined ? 0.18 : Number(op.asi),
    dimension: Number(op.dimension ?? 3),
  });
  const archivo = path.join(dir, `f-${i}.js`);
  fs.writeFileSync(archivo, js);
  sentencias.push({ i, js, archivo });
}

let resultados = await charco(
  sentencias.map((s) => async () => {
    const r = await lanzar(s.i, s.archivo, false);
    r.js = s.js;
    return r;
  }),
  JOBS,
);

const contadores = { porTipo: {}, fallos: 0 };
for (const r of resultados) {
  contadores.porTipo[r.tipo] = (contadores.porTipo[r.tipo] ?? 0) + 1;
  if (r.tipo !== "idéntico") contadores.fallos++;
}

// 2) minimizar los fallos que merecen la pena (hasta MAX_MIN, agrupados por firma)
const candidatos = [];
const vistos = new Set();
for (const r of resultados) {
  if (r.tipo === "idéntico" || r.tipo === "hijo-murió") continue;
  if (r.tipo === "timeout-node" || r.tipo === "timeout-lua") continue; // un programa lento no se minimiza: se reporta tal cual
  // `cuelga-ambos`: el generador produjo un bucle que no termina en NINGÚN
  // motor, así que no hay nada que comparar ni que arreglar aquí.
  if (r.tipo === "cuelga-ambos") continue;
  const f = firma(r);
  if (vistos.has(f)) continue;
  vistos.add(f);
  if (candidatos.length < MAX_MIN) candidatos.push(r);
}

if (MINIMIZAR && candidatos.length) {
  console.log(`minimizando ${candidatos.length} fallos (uno por firma)`);
  const min = await charco(
    candidatos.map((c) => async () => {
      const archivo = path.join(dir, `m-${c.indice}.js`);
      fs.writeFileSync(archivo, c.js);
      const r = await lanzar(c.indice, archivo, true);
      r.js = c.js;
      r.tipo = r.tipo || c.tipo;
      return r;
    }),
    Math.min(3, JOBS),
  );
  for (const m of min) {
    const i = resultados.findIndex((x) => x.indice === m.indice);
    if (i >= 0) resultados[i] = { ...resultados[i], ...m };
  }
}

// 3) agrupar
const grupos = new Map();
for (const r of resultados) {
  if (r.tipo === "idéntico") continue;
  const f = firma(r);
  if (!grupos.has(f)) grupos.set(f, { firma: f, ejemplos: [], titulo: tituloDe(r), conocido: esConocido(r), mejor: r });
  const g = grupos.get(f);
  g.ejemplos.push(r);
  if (r.minimizado && (!g.mejor.minimizado || r.minimizado.length < g.mejor.minimizado.length)) g.mejor = r;
}

const ordenados = [...grupos.values()].sort((a, b) => {
  const pa = a.mejor.minimizado ? 0 : 1;
  const pb = b.mejor.minimizado ? 0 : 1;
  if (pa !== pb) return pa - pb;
  return (a.mejor.minimizado ?? "").length - (b.mejor.minimizado ?? "").length;
});

escribirInforme(resultados, ordenados, contadores, Date.now() - inicio);

// 4) resumen por consola
console.log(`\n${N} programas en ${((Date.now() - inicio) / 1000).toFixed(1)} s`);
for (const [k, v] of Object.entries(contadores.porTipo).sort((a, b) => b[1] - a[1])) console.log(`  ${String(v).padStart(5)}  ${k}`);
console.log(`\nbugs distintos: ${ordenados.length} (informe en ${path.relative(raiz, SALIDA)})`);
for (const g of ordenados.slice(0, TOP)) {
  const e = g.mejor;
  console.log(`\n- ${g.titulo}${g.conocido ? "  [conocido: " + g.conocido + "]" : ""} ×${g.ejemplos.length}`);
  console.log(`  semilla ${SEMILLA} índice ${e.indice} tipo ${e.tipo}`);
  if (e.nota) console.log(`  nota: ${String(e.nota).replace(/\n/g, " ").slice(0, 150)}`);
  if (e.minimizado) {
    console.log("  minimizado:");
    console.log(e.minimizado.split("\n").slice(0, 12).map((l) => "    " + l).join("\n"));
    console.log(`  node: ${JSON.stringify(String(e.nodeMin ?? e.node ?? "").slice(0, 120))}`);
    console.log(`  lua : ${JSON.stringify(String(e.luaMin ?? e.lua ?? "").slice(0, 120))}`);
  }
}
if (op.prueba) {
  const nuevos = ordenados.filter(
    (g) => !g.conocido && !["rechazo", "analizador", "cuelga-ambos", "timeout-node", "timeout-lua"].includes(g.mejor.tipo),
  ).length;
  console.log(`\n--prueba: ${nuevos} divergencias nuevas, ${contadores.porTipo["js-invalido"] ?? 0} programas inválidos del generador, ${contadores.porTipo["analizador"] ?? 0} rechazos del analizador sobre JS válido`);
  if (nuevos || (contadores.porTipo["js-invalido"] ?? 0) || (contadores.porTipo["analizador"] ?? 0)) process.exit(1);
}
fs.rmSync(dir, { recursive: true, force: true });

function tituloDe(r) {
  if (r.tipo === "cuelga-ambos") return "no termina en ningún motor (bucle del generador)";
  if (r.tipo === "timeout-node" || r.tipo === "timeout-lua") return `${r.tipo} (programa lento, no es divergencia)`;
  if (r.tipo === "rechazo") return `rechazo: ${String(r.nota ?? "").slice(0, 60)}`;
  if (r.tipo === "analizador") return `analizador: ${String(r.nota ?? "").slice(0, 60)}`;
  if (r.tipo === "timeout-lua") return "Lua no terminó";
  if (r.tipo === "timeout-node") return "Node no terminó";
  const a = String(r.nodeMin ?? r.node ?? "").split("\n");
  const b = String(r.luaMin ?? r.lua ?? "").split("\n");
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i] !== b[i]) return `línea ${i + 1}: node ${JSON.stringify((a[i] ?? "").slice(0, 40))} vs lua ${JSON.stringify((b[i] ?? "").slice(0, 40))}`;
  }
  return `${r.tipo}: ${String(r.nota ?? "").slice(0, 70)}`;
}
