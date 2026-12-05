/**
 * Ejecutor de UN programa para el fuzzador JS → Lua.
 *
 * Lo lanza `scripts/fuzz-j2l.mjs` como proceso hijo, una vez por programa. Que
 * sea un proceso (y no una función del conductor) es lo que permite ponerle
 * **timeout a todo**: si el analizador, el traductor, Node o Lua se cuelga, el
 * conductor lo mata, anota `timeout` y sigue con el siguiente. En este proyecto
 * ya hubo un agente que pasó 2 h 48 min al 99 % de CPU por no cerrar esa puerta.
 *
 * Uso (normalmente sólo lo llama el conductor):
 *
 *   node scripts/fuzz-run.mjs --js=/tmp/x/f-7.js --jsrt=/tmp/x/jsrt.lua \
 *        --etiqueta=7 [--minimizar]
 *
 * Imprime una última línea `::FZ::{…json…}`:
 *
 *   { tipo, nota, node, lua, minimizado, nodeMin, luaMin, evals, luaTraducido }
 *
 * `tipo` sale de esta lista, y el conductor la usa para el recuento:
 *
 * - `idéntico`     misma salida estándar (y los dos terminan igual o los dos
 *                  lanzan: el texto del error no es comparable entre motores).
 * - `divergencia`  misma terminación, salida distinta.
 * - `sólo-node`    Node lanzó y Lua no (o Lua imprimió lo que no debía).
 * - `sólo-lua`     Node imprimió y Lua se cayó.
 * - `rechazo`      el traductor se negó (no es un fallo: se recuentan aparte).
 * - `analizador`   `parseJs` rechaza un programa que Node acepta.
 * - `js-invalido`  el generador emitió algo que ni Node entiende.
 * - `timeout-node` / `timeout-lua` no terminó en su presupuesto.
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const argv = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const m = /^--([^=]+)(?:=(.*))?$/.exec(a);
    return m ? [m[1], m[2] ?? true] : [a, true];
  }),
);

const LUA_BIN = process.env.LUA_BIN || path.join(process.env.HOME, ".cache/lua/lua-5.4.7/src/lua");
const archJs = argv.js;
const jsrt = argv.jsrt;
const etiqueta = String(argv.etiqueta ?? "x");
const quiereMinimizar = Boolean(argv.minimizar);
// Presupuesto del hijo entero: el conductor manda el suyo, aquí se deja margen
// para que el minimizador pare solo antes de que lo maten.
const presupuestoMs = Number(argv.presupuesto ?? 40) * 1000;
const limiteMinimizar = Math.max(4000, presupuestoMs - 8000);

const { parseJs } = await import(path.join(raiz, "src", "jsParser.ts"));
const { traducir } = await import(path.join(raiz, "src", "jsToLua.ts"));
const { tokenizeJs } = await import(path.join(raiz, "src", "jsLexer.ts"));

const dirTrabajo = fs.mkdtempSync(path.join(path.dirname(archJs), `run${etiqueta}-`));
const archivoJs = path.join(dirTrabajo, "p.js");
const archivoLua = path.join(dirTrabajo, "p.lua");
const LIMITE_SALIDA = 20_000;

function recorta(s) {
  return s.length > LIMITE_SALIDA ? s.slice(0, LIMITE_SALIDA) + "\n…[recortado]" : s;
}

/**
 * Quita los marcos de pila de un `Error` impreso con `console.log`. Node
 * escribe `    at Object.<anonymous> (/tmp/…/p.js:28:9)` con la ruta y la línea
 * de SU archivo; el Lua generado no puede reproducirlas (ni tiene por qué: el
 * traducido no mantiene un mapa de líneas). La PRIMERA línea —`TypeError: …`—
 * sí se compara, que es el mensaje. Sin esto, cualquier programa que imprima un
 * Error es una divergencia permanente por un dato que no es del programa.
 */
function sinPila(s) {
  return s
    .split("\n")
    .filter((l) => !/^\s+at .+/.test(l))
    .join("\n");
}

/** Ejecuta con timeout y condición de salida siempre (nulidad incluida). */
function correr(cmd, args, ms) {
  const r = spawnSync(cmd, args, { encoding: "utf8", timeout: ms, cwd: raiz });
  if (r.error && (r.error.code === "ETIMEDOUT" || r.signal)) return { timeout: true, stdout: "", stderr: "", codigo: null };
  return { timeout: false, stdout: recorta(r.stdout ?? ""), stderr: (r.stderr ?? "").trim(), codigo: r.status };
}

/**
 * Programa → veredicto. `conLua` pide que se devuelva el Lua traducido (sólo
 * para el caso minimizado: es lo que hay que leer para arreglar el bug).
 */
function evaluar(codigo, opciones = {}) {
  let arbol;
  try {
    arbol = parseJs(codigo);
  } catch (e) {
    // ¿Es culpa nuestra o del generador? Se decide con Node, que es la referencia.
    fs.writeFileSync(archivoJs, codigo);
    const sintaxis = correr("node", ["--check", archivoJs], 6000);
    if (sintaxis.timeout) return { tipo: "analizador", nota: `parseJs: ${String(e.message).slice(0, 160)}`, sena: "analizador|cuelga" };
    if (sintaxis.codigo !== 0) return { tipo: "js-invalido", nota: `Node: ${(sintaxis.stderr.split("\n")[1] ?? "").trim() || String(e.message).slice(0, 120)}`, sena: "js-invalido" };
    return { tipo: "analizador", nota: String(e.message).slice(0, 200), sena: `analizador|${String(e.message).replace(/\(\d+:\d+\)/, "").slice(0, 90)}` };
  }
  let lua;
  try {
    lua = traducir(arbol).lua;
  } catch (e) {
    return { tipo: "rechazo", nota: String(e.message).slice(0, 200), sena: `rechazo|${String(e.message).replace(/\(línea \d+\)/, "").slice(0, 90)}` };
  }
  fs.writeFileSync(archivoJs, codigo);
  fs.writeFileSync(archivoLua, `dofile(${JSON.stringify(jsrt)})\n` + lua);
  const n = correr("node", [archivoJs], opciones.nodeMs ?? 8000);
  const l = correr(LUA_BIN, [archivoLua], opciones.luaMs ?? 8000);
  if (n.timeout) {
    // Si el programa no termina en NINGÚN motor, no falta nada del traductor: el
    // generador produjo un bucle infinito (`do { c22 = 0; c22++ } while (c22 < 3)`
    // vuelve a 0 en cada vuelta). Se marca aparte para no contarlo como bug
    // nuestro, y se dice cuál de los dos se colgó.
    if (l.timeout) return { tipo: "cuelga-ambos", nota: "no termina ni con Node ni con Lua", sena: "cuelga-ambos|generador" };
    return { tipo: "timeout-node", nota: "Node no terminó en el presupuesto" };
  }
  if (l.timeout) return { tipo: "timeout-lua", nota: "Lua no terminó en el presupuesto", sena: "timeout-lua|cuelga", luaTraducido: opciones.conLua ? lua : undefined };
  const nodeOk = n.codigo === 0;
  const luaOk = l.codigo === 0;
  const nOut = sinPila(n.stdout);
  const lOut = sinPila(l.stdout);
  const mismo = nOut === lOut;
  let tipo = "idéntico";
  if (!mismo) tipo = nodeOk && !luaOk ? "sólo-lua" : !nodeOk && luaOk ? "sólo-node" : "divergencia";
  else if (nodeOk !== luaOk) tipo = nodeOk ? "sólo-node" : "sólo-lua";
  const primera = (nodeOk ? n : l).stderr.split("\n").find(Boolean) ?? "";
  const r = {
    tipo,
    node: nOut,
    lua: lOut,
    nota: nodeOk !== luaOk || !nodeOk ? `node=${n.codigo} lua=${l.codigo} · ${primera}`.slice(0, 220) : "",
    stderrNode: n.stderr.split("\n").find(Boolean) ?? "",
    stderrLua: l.stderr.split("\n").find(Boolean) ?? "",
    luaTraducido: opciones.conLua ? lua : undefined,
  };
  r.sena = sena(r);
  return r;
}

/**
 * Firma de un resultado: el par de líneas que primero difiere, más la clase de
 * error de cada motor si lo hubo. La usa el minimizador para exigir que el
 * candidato siga siendo EL MISMO fallo.
 */
function sena(r) {
  const a = String(r.node ?? "").split("\n");
  const b = String(r.lua ?? "").split("\n");
  let par = "mismo-stdout";
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i] !== b[i]) {
      const plano = (x) => (x ?? "<fin>").replace(/-?\d+(\.\d+)?/g, "#").trim().slice(0, 70);
      par = `${i}:${plano(a[i])}=>${plano(b[i])}`;
      break;
    }
  }
  return `${r.tipo}|${par}|${claseError(r.stderrNode)}/${claseError(r.stderrLua)}`;
}

/** `ReferenceError: x is not defined` -> `ReferenceError`; en Lua, su frase. */
function claseError(texto) {
  const t = String(texto ?? "").trim();
  if (!t) return "";
  const m = /^\S+:\d+: (.*)$/.exec(t) || /^(\w*Error)\b/.exec(t) || /^(.{0,48})/.exec(t);
  return (m ? m[1] : t).slice(0, 48);
}

// --------------------------------------------------------- minimización

/**
 * Delta-debugging en tres pasadas:
 *
 * 1. **sentencias de nivel superior** — `parseJs` dice la línea de cada una, así
 *    que se parte el programa en bloques contiguos y se quitan bloques. Es lo
 *    que sobrevive a un `if` de cinco líneas.
 * 2. **líneas sueltas** — por si dentro del bloque queda grasa.
 * 3. **literales** — números a 0/1/2/7/1.5 y cadenas a "a"/"ab"/"1"/"", usando el
 *    lexer del proyecto para no romper una cadena que parece un número.
 *
 * Un candidato vale si tiene la MISMA firma que el original: mismo tipo, misma
 * primera línea divergente y mismas clases de error. Con sólo el tipo, el
 * minimizador se conformaba con borrar una declaración y quedarse en un
 * `ReferenceError` de Node frente a un `nil` de Lua: diverge, pero de otra cosa.
 */
function minimizar(texto, senaDeseada) {
  let evals = 0;
  const inicio = Date.now();
  const sigueFallando = (candidato) => {
    if (evals >= 260 || Date.now() - inicio > limiteMinimizar) return false;
    if (!candidato.trim()) return false;
    evals++;
    const r = evaluar(candidato, { nodeMs: 4000, luaMs: 4000 });
    if (process.env.FZ_DEBUG) console.error(`[dbg] eval ${evals} len ${candidato.length} ${r.sena ?? r.tipo}`);
    return r.sena === senaDeseada;
  };

  const porSentencias = (txt) => {
    const lineas = txt.split("\n");
    try {
      const p = parseJs(txt);
      const empiezos = p.body.map((s) => Math.max(1, s.line ?? 1)).filter((n, i, a) => i === 0 || n > a[i - 1]);
      if (empiezos.length < 2) return null;
      const partes = [];
      for (let i = 0; i < empiezos.length; i++) {
        const desde = empiezos[i] - 1;
        const hasta = i + 1 < empiezos.length ? empiezos[i + 1] - 1 : lineas.length;
        partes.push(lineas.slice(desde, hasta).join("\n") + "\n");
      }
      return partes;
    } catch {
      return null;
    }
  };
  const porLineas = (txt) => txt.split("\n").map((l) => l + "\n");

  const ddmin = (txt, trozos) => {
    let actual = txt;
    const pasadas = trozos === porLineas ? [porSentencias, porLineas] : [trozos, porLineas];
    for (const dividir of pasadas) {
      let n = 2;
      for (let guardas = 0; guardas < 40; guardas++) {
        const partes = dividir(actual) ?? porLineas(actual);
        if (partes.length < 2) break;
        let mejor = null;
        for (let i = 0; i < partes.length; i++) {
          const candidato = partes.filter((_, j) => j !== i).join("");
          if (candidato.length < actual.length && sigueFallando(candidato)) {
            mejor = candidato;
            break;
          }
        }
        if (mejor !== null) {
          actual = mejor;
          n = 2;
          continue;
        }
        if (n >= partes.length) break;
        const tam = Math.ceil(partes.length / n);
        let encontrado = false;
        for (let i = 0; i < partes.length; i += tam) {
          const grupo = partes.slice(i, i + tam).join("");
          if (grupo.trim() && sigueFallando(grupo)) {
            actual = grupo;
            n = 2;
            encontrado = true;
            break;
          }
        }
        if (!encontrado) n = Math.min(n * 2, partes.length + 1);
        if (n > partes.length) break;
      }
    }
    return actual;
  };

  let mejor = ddmin(texto, porSentencias);
  mejor = encogeLiterales(mejor, sigueFallando);
  mejor = ddmin(mejor, porLineas);
  return { texto: mejor, evals };
}

/** Números y cadenas a su forma más corta que sigue fallando. */
function encogeLiterales(texto, sigueFallando) {
  let tokens;
  try {
    tokens = tokenizeJs(texto);
  } catch {
    return texto;
  }
  const candidatos = [];
  for (const t of tokens) {
    if (t.k === "num") candidatos.push({ 原文: t.raw, alternativas: ["0", "1", "2", "7", "1.5"] });
    else if (t.k === "str") candidatos.push({ 原文: t.raw, alternativas: ['"a"', '"ab"', '"1"', '""'] });
    else if (t.k === "tmpl") candidatos.push({ 原文: t.raw, alternativas: ['"a"', '""'] });
  }
  let actual = texto;
  for (const c of candidatos.slice(0, 45)) {
    // Un literal de una unidad (o vacío) multiplicaría el texto con `split` +
    // `join`: aquí se exige que quepa y que el candidato no crezca. Sin esta
    // guarda el proceso se comió 1 GB en nueve segundos.
    if (c.原文.length < 2 || !actual.includes(c.原文)) continue;
    for (const alt of c.alternativas) {
      if (alt === c.原文) continue;
      const candidato = actual.split(c.原文).join(alt);
      if (candidato.length > actual.length) continue;
      if (candidato !== actual && sigueFallando(candidato)) {
        actual = candidato;
        break;
      }
    }
  }
  return actual;
}

// ---------------------------------------------------------------------- main

const fuente = fs.readFileSync(archJs, "utf8");
let resultado = evaluar(fuente);

if (quiereMinimizar && ["divergencia", "sólo-node", "sólo-lua", "timeout-lua"].includes(resultado.tipo)) {
  const inicio = Date.now();
  const { texto, evals } = minimizar(fuente, resultado.sena);
  const r2 = evaluar(texto, { nodeMs: 6000, luaMs: 6000, conLua: true });
  resultado = {
    ...resultado,
    minimizado: texto,
    minimizadoTipo: r2.tipo,
    nodeMin: r2.node ?? "",
    luaMin: r2.lua ?? "",
    notaMin: r2.nota,
    luaTraducido: r2.luaTraducido,
    evals,
    msMinimizar: Date.now() - inicio,
  };
}

const { ...resto } = resultado;
resto.node = resto.node ? recorta(resto.node) : "";
resto.lua = resto.lua ? recorta(resto.lua) : "";
if (!resto.minimizado) delete resto.luaTraducido;
resto.etiqueta = Number(etiqueta) || etiqueta;
fs.rmSync(dirTrabajo, { recursive: true, force: true });
console.log("::FZ::" + JSON.stringify(resto));
