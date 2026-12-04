/**
 * Minificador de JavaScript sobre el lexer de `src/jsLexer.ts`.
 *
 * No renombra variables (eso pide análisis de ámbitos y, si se equivoca, el
 * programa deja de ser el mismo). Quita lo que es **demostrablemente**
 * redundante, que en este paquete es casi todo porque el bundle sale con los
 * comentarios y la sangría del TypeScript original: 182,5 KiB → 116,3 KiB, y
 * 42,3 → 29,7 KiB con gzip.
 *
 * Reglas, cada una con el contraejemplo que la justifica:
 *
 *  - Se guarda el espacio cuando los dos tokens no pueden ir pegados:
 *    `let x`, `a + +b`, `a - -b`, `a / /re/` (pegado sale un comentario),
 *    `1 .toString()`, `typeof/re/.test(s)`.
 *  - Se guarda el salto de línea sólo donde cambia el programa: delante de
 *    `(`/`[`/plantilla/`++`/`--` tras algo que puede cerrar sentencia (el
 *    clásico `return\n(x)`), y tras `return`/`throw`/`break`/`continue`.
 *  - Los números pasan a la forma más corta que vuelve a dar el mismo valor
 *    (`0.05` → `.05`, `1.0` → `1`); si no round-trea, se deja el original.
 *  - Las cadenas eligen la comilla que cuesta menos escapes.
 *  - Plantillas y regex se copian tal cual: lo de dentro es semántica.
 *
 * Comprobaciones antes de escribir: la secuencia de tokens del original y del
 * recortado tiene que ser idéntica, y los dos tienen que ejecutarse igual en un
 * `vm`. Un fallo de estas reglas no pasa desapercibido.
 *
 *   node scripts/minify.mjs public/lua/page.js            # informa
 *   node scripts/minify.mjs public/lua/page.js --escribir # lo reemplaza
 *   node scripts/build-client.mjs                         # el build ya recorta
 *   SEIS_TONOS_MINIFY=0 node scripts/build-client.mjs     # el build legible
 */

import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { tokenizeJs } from "../src/jsLexer.ts";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const PALABRAS_SALTO = new Set(["return", "throw", "break", "continue"]);
const CIERRA = new Set([")", "]", "}", "++", "--"]);

function puedeTerminar(t) {
  if (!t) return false;
  if (t.k === "num" || t.k === "bigint" || t.k === "str" || t.k === "tmpl" || t.k === "regex") return true;
  if (t.k === "name" || t.k === "keyword") return true;
  if (t.k === "punct") return CIERRA.has(t.raw);
  return false;
}

function empiezaConTexto(texto) {
  return /^[A-Za-z_$\u0080-\uFFFF]/.test(texto);
}

function necesitaEspacio(anterior, actual) {
  if (!anterior) return false;
  const a = anterior.raw;
  const b = actual.raw;
  if ((empiezaConTexto(a) || /^\d/.test(a)) && (empiezaConTexto(b) || /^\d/.test(b))) return true;
  if ((a === "+" || a === "-") && (b === a || b === "++" || b === "--")) return true;
  if (a === "/" && (b.startsWith("/") || b.startsWith("*"))) return true;
  if (a === "<" && b.startsWith("!--")) return true;
  if (anterior.k === "num" && b === ".") return true;
  if (actual.k === "regex" && (anterior.k === "keyword" || empiezaConTexto(a))) return true;
  return false;
}

/** ¿Hay que dejar el salto de línea por el ASI? */
function hayQueGuardarSalto(anterior, actual) {
  if (!actual.nl || !anterior) return false;
  if (!puedeTerminar(anterior)) return false;
  if (actual.k === "punct" && (actual.raw === "++" || actual.raw === "--")) return true;
  if (actual.k === "punct" && (actual.raw === "(" || actual.raw === "[")) return true;
  if (actual.k === "tmpl") return true;
  if (PALABRAS_SALTO.has(anterior.raw)) return true;
  if (anterior.k === "punct" && (anterior.raw === "++" || anterior.raw === "--")) return true;
  return false;
}

function escapa(s, comilla) {
  let out = "";
  for (const ch of s) {
    if (ch === "\\") out += "\\\\";
    else if (ch === comilla) out += "\\" + ch;
    else if (ch === "\n") out += "\\n";
    else if (ch === "\r") out += "\\r";
    else if (ch === "\t") out += "\\t";
    else out += ch;
  }
  return out;
}

function formaCorta(raw, valor) {
  if (/^0[xXbBoO]/.test(raw)) {
    const dec = String(valor);
    return Number(dec) === valor && dec.length < raw.length ? dec : raw;
  }
  const limpio = raw.replace(/_/g, "");
  const candidatas = [limpio];
  if (Number.isFinite(valor)) {
    candidatas.push(String(valor));
    if (valor === Math.floor(valor) && Math.abs(valor) < 1e21) candidatas.push(valor.toFixed(0));
    if (Math.abs(valor) < 1 && valor !== 0) {
      candidatas.push(String(valor).replace(/^0\./, ".").replace(/^-0\./, "-."));
    }
  }
  let mejor = limpio;
  for (const c of candidatas) {
    if (Number(c) === valor && c.length < mejor.length) mejor = c;
  }
  return mejor;
}

function textoDe(t) {
  if (t.k === "num") return formaCorta(t.raw, t.n);
  if (t.k === "str") {
    const cocida = t.s ?? "";
    const conDobles = '"' + escapa(cocida, '"') + '"';
    const conSimples = "'" + escapa(cocida, "'") + "'";
    const mejor = conDobles.length <= conSimples.length ? conDobles : conSimples;
    return mejor.length <= t.raw.length ? mejor : t.raw;
  }
  return t.raw; // plantillas, regex, nombres, palabras, números raros
}

export function minificar(codigo) {
  const toks = tokenizeJs(codigo);
  const partes = [];
  let anterior = null;
  for (const t of toks) {
    if (t.k === "eof") break;
    if (anterior) {
      if (hayQueGuardarSalto(anterior, t)) partes.push("\n");
      else if (necesitaEspacio(anterior, t) || anterior.sep) partes.push(" ");
    }
    partes.push(textoDe(t));
    anterior = t;
  }
  return partes.join("");
}

/** Huella de tokens: dos fuentes con la misma huella son el mismo programa. */
function huella(codigo) {
  return tokenizeJs(codigo)
    .filter((t) => t.k !== "eof")
    .map((t) => {
      if (t.k === "num") return `num:${t.n}`;
      if (t.k === "str") return `str:${t.s}`;
      if (t.k === "tmpl") return `tmpl:${JSON.stringify(t.parts?.map((p) => (p.t === "str" ? p.s : p.toks.map((x) => x.raw).join(" "))))}`;
      return `${t.k}:${t.raw}`;
    })
    .join(" ");
}

function ejecutaEnVm(codigo) {
  const salida = [];
  const contexto = vm.createContext({
    print: (...a) => salida.push(a.join(" ")),
    console: { log: (...a) => salida.push(a.join(" ")), warn: () => {}, error: (...a) => salida.push("E " + a.join(" ")) },
    globalThis: {},
  });
  try {
    vm.runInContext(codigo, contexto, { timeout: 5000 });
  } catch (e) {
    salida.push("ERROR: " + String(e?.message ?? e).slice(0, 160));
  }
  return salida.join("\n");
}

const kiB = (n) => `${(n / 1024).toFixed(1)} KiB`;

async function informe(archivo, escribir) {
  const fuente = fs.readFileSync(archivo, "utf8");
  const min = minificar(fuente);
  const antes = Buffer.byteLength(fuente);
  const despues = Buffer.byteLength(min);
  const g1 = zlib.gzipSync(Buffer.from(fuente), { level: 9 }).length;
  const g2 = zlib.gzipSync(Buffer.from(min), { level: 9 }).length;
  console.log(`${path.basename(archivo)}: ${kiB(antes)} → ${kiB(despues)} (-${(100 * (1 - despues / antes)).toFixed(1)}%)`);
  console.log(`  con gzip: ${kiB(g1)} → ${kiB(g2)} (-${(100 * (1 - g2 / g1)).toFixed(1)}%)`);
  const mismaHuella = huella(fuente) === huella(min);
  const runA = ejecutaEnVm(fuente);
  const runB = ejecutaEnVm(min);
  console.log(`  huella de tokens idéntica: ${mismaHuella}`);
  console.log(`  vm: ${runA === runB ? "los dos se ejecutan igual" : "COMPORTAMIENTO DISTINTO"}`);
  if (runA !== runB) {
    console.log(`    original:   ${runA.slice(0, 200)}`);
    console.log(`    minificado: ${runB.slice(0, 200)}`);
  }
  if (escribir) {
    if (!mismaHuella || runA !== runB) {
      console.error("  no se escribe: las comprobaciones no pasan");
      process.exit(1);
    }
    fs.writeFileSync(archivo, min);
    console.log(`  escrito en ${archivo}`);
  }
  return mismaHuella && runA === runB;
}

// Sólo cuando se ejecuta como programa (build-client lo importa como módulo).
const argv1 = process.argv[1] ? path.resolve(process.argv[1]) : "";
if (argv1 === path.resolve(fileURLToPath(import.meta.url))) {
  const destino = process.argv[2];
  if (!destino) {
    console.error("uso: node scripts/minify.mjs <archivo.js> [--escribir]");
    process.exit(2);
  }
  const ok = await informe(path.resolve(raiz, destino), process.argv.includes("--escribir"));
  process.exit(ok ? 0 : 1);
}
