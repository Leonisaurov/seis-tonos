/**
 * Minificador de JavaScript sobre el lexer de `src/jsLexer.ts`.
 *
 * Acorta bindings locales (incluidas declaraciones de función y clase) y
 * parámetros mediante los símbolos del parser de TypeScript. No cambia
 * propiedades ni nombres exportados. El resto del recorte es
 * **demostrablemente** redundante y conserva la estructura de tokens.
 *
 * Reglas, cada una con el contraejemplo que la justifica:
 *
 *  - Se guarda el espacio cuando los dos tokens no pueden ir pegados:
 *    `let x`, `a + +b`, `a - -b`, `a / /re/` (pegado sale un comentario),
 *    `1 .toString()`, `typeof/re/.test(s)`.
 *  - Se conserva la frontera de línea cuando puede iniciar otra sentencia,
 *    y tras palabras con restricción de salto (`return`, `yield`, `async`, etc.).
 *  - Los números pasan a la forma más corta que vuelve a dar el mismo valor
 *    (`0.05` → `.05`, `1.0` → `1`); si no round-trea, se deja el original.
 *  - Las cadenas eligen la comilla que cuesta menos escapes.
 *  - Plantillas y regex se copian tal cual: lo de dentro es semántica.
 *
 * Comprobaciones antes de escribir: los tokens del código ya renombrado y del
 * recortado tienen que ser idénticos, y original/resultado deben ejecutarse
 * igual en un `vm`. Un fallo de estas reglas no pasa desapercibido.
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
import ts from "typescript";
import { tokenizeJs } from "../src/jsLexer.ts";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const PALABRAS_SALTO = new Set(["return", "throw", "break", "continue", "yield", "async"]);
const CIERRA = new Set([")", "]", "}", "++", "--"]);

function puedeTerminar(t) {
  if (!t) return false;
  if (t.k === "num" || t.k === "bigint" || t.k === "str" || t.k === "tmpl" || t.k === "regex") return true;
  if (t.k === "name" || t.k === "keyword") return true;
  if (t.k === "punct") return CIERRA.has(t.raw);
  return false;
}

function puedeEmpezarSentencia(t) {
  if (["name", "keyword", "num", "bigint", "str", "tmpl", "regex"].includes(t.k)) return true;
  return t.k === "punct" && ["{", "!", "~"].includes(t.raw);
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
  if (a === "?" && actual.k === "num" && textoDe(actual).startsWith(".")) return true;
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
  if (puedeEmpezarSentencia(actual)) return true;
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

export function renombrarLocales(codigo) {
  const fileName = path.join(raiz, ".minify-input.js");
  const source = ts.createSourceFile(fileName, codigo, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const options = { allowJs: true, checkJs: false, noLib: true, noResolve: true, target: ts.ScriptTarget.Latest };
  const host = ts.createCompilerHost(options);
  host.getSourceFile = (name) => path.resolve(name) === fileName ? source : undefined;
  host.fileExists = (name) => path.resolve(name) === fileName;
  host.readFile = (name) => path.resolve(name) === fileName ? codigo : undefined;
  const checker = ts.createProgram([fileName], options, host).getTypeChecker();
  const names = new Set();
  const groups = new Map();
  const symbols = new Map();
  let dynamicScope = false;
  const exportedSymbols = new Set();
  const esModuloIife = (funcion) => {
    const parens = funcion.parent;
    if (!parens || !ts.isParenthesizedExpression(parens)) return false;
    const llamada = parens.parent;
    if (!llamada || !ts.isCallExpression(llamada) || llamada.expression !== parens) return false;
    const declaracion = llamada.parent;
    return !!declaracion && ts.isVariableDeclaration(declaracion) && declaracion.initializer === llamada &&
      ts.isIdentifier(declaracion.name) && declaracion.name.text.startsWith("mod_");
  };
  const collectExports = (node) => {
    if (ts.isReturnStatement(node) && node.expression && ts.isObjectLiteralExpression(node.expression)) {
      const funcion = node.parent?.parent;
      if (funcion && ts.isFunctionExpression(funcion) && esModuloIife(funcion)) {
        for (const propiedad of node.expression.properties) {
          const symbol = ts.isShorthandPropertyAssignment(propiedad)
            ? checker.getShorthandAssignmentValueSymbol(propiedad)
            : ts.isPropertyAssignment(propiedad) && ts.isIdentifier(propiedad.initializer)
              ? checker.getSymbolAtLocation(propiedad.initializer)
              : undefined;
          if (symbol) exportedSymbols.add(symbol);
        }
      }
    }
    ts.forEachChild(node, collectExports);
  };
  collectExports(source);
  const enclosingFunction = (node) => {
    for (let p = node; p && p !== source; p = p.parent) {
      if (ts.isFunctionLike(p)) return p;
    }
    return null;
  };
  const bind = (name, scope) => {
    if (ts.isIdentifier(name)) {
      const symbol = checker.getSymbolAtLocation(name);
      if (!symbol || !scope || exportedSymbols.has(symbol)) return;
      symbols.set(symbol, { name: name.text, scope, pos: name.getStart(source) });
      let group = groups.get(scope);
      if (!group) groups.set(scope, group = new Map());
      if (!group.has(symbol)) group.set(symbol, symbols.get(symbol));
    } else if (ts.isObjectBindingPattern(name) || ts.isArrayBindingPattern(name)) {
      for (const element of name.elements) if (ts.isBindingElement(element)) bind(element.name, scope);
    }
  };
  const collect = (node) => {
    if (ts.isWithStatement(node) || (
      ts.isCallExpression(node) && !node.questionDotToken && ts.isIdentifier(node.expression) && node.expression.text === "eval"
    )) dynamicScope = true;
    if (ts.isIdentifier(node)) names.add(node.text);
    if (ts.isVariableDeclaration(node) || ts.isParameter(node)) {
      bind(node.name, enclosingFunction(node.parent));
    } else if (ts.isFunctionDeclaration(node) && node.name) {
      bind(node.name, enclosingFunction(node.parent));
    } else if (ts.isClassDeclaration(node) && node.name) {
      bind(node.name, enclosingFunction(node.parent));
    }
    ts.forEachChild(node, collect);
  };
  collect(source);
  if (dynamicScope) return codigo;

  const frequencies = new Map();
  const countReferences = (node) => {
    if (ts.isIdentifier(node)) {
      const parent = node.parent;
      const symbol = ts.isShorthandPropertyAssignment(parent)
        ? checker.getShorthandAssignmentValueSymbol(parent)
        : checker.getSymbolAtLocation(node);
      if (symbols.has(symbol)) frequencies.set(symbol, (frequencies.get(symbol) ?? 0) + 1);
    }
    ts.forEachChild(node, countReferences);
  };
  countReferences(source);

  const renamed = new Map();
  const alphabet = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ_$";
  const candidateAt = (index) => {
    let name = "";
    do {
      name = alphabet[index % alphabet.length] + name;
      index = Math.floor(index / alphabet.length) - 1;
    } while (index >= 0);
    return name;
  };
  const parentFunction = (scope) => enclosingFunction(scope.parent);
  const assignedScopes = new Set();
  const assignScope = (scope) => {
    if (assignedScopes.has(scope)) return;
    const parent = parentFunction(scope);
    if (parent) assignScope(parent);
    const taken = new Set(names);
    for (let p = parent; p; p = parentFunction(p)) {
      for (const [symbol, short] of renamed) if (symbols.get(symbol)?.scope === p) taken.add(short);
    }
    const entries = [...(groups.get(scope)?.entries() ?? [])]
      .sort((a, b) => (frequencies.get(b[0]) ?? 0) - (frequencies.get(a[0]) ?? 0) ||
        b[1].name.length - a[1].name.length || a[1].pos - b[1].pos);
    let index = 0;
    for (const [symbol, info] of entries) {
      let short = null;
      while (true) {
        const candidate = candidateAt(index++);
        if (candidate.length >= info.name.length) break;
        if (taken.has(candidate) || ts.stringToToken(candidate) !== undefined) continue;
        short = candidate;
        break;
      }
      if (short !== null) {
        renamed.set(symbol, short);
        taken.add(short);
      }
    }
    assignedScopes.add(scope);
  };
  for (const scope of groups.keys()) assignScope(scope);
  if (!renamed.size) return codigo;

  const edits = [];
  const references = (node) => {
    if (ts.isIdentifier(node)) {
      const parent = node.parent;
      const symbol = ts.isShorthandPropertyAssignment(parent)
        ? checker.getShorthandAssignmentValueSymbol(parent)
        : checker.getSymbolAtLocation(node);
      const short = renamed.get(symbol);
      if (short !== undefined) {
        const start = node.getStart(source);
        const end = node.end;
        const original = codigo.slice(start, end);
        const shorthandBinding = ts.isBindingElement(parent) && parent.name === node &&
          !parent.propertyName && ts.isObjectBindingPattern(parent.parent);
        if (shorthandBinding || (ts.isShorthandPropertyAssignment(parent) && parent.name === node)) {
          edits.push({ start, end, text: `${original}:${short}` });
        } else {
          edits.push({ start, end, text: short });
        }
      }
    }
    ts.forEachChild(node, references);
  };
  references(source);
  edits.sort((a, b) => b.start - a.start);
  let output = codigo;
  for (const edit of edits) output = output.slice(0, edit.start) + edit.text + output.slice(edit.end);
  return output;
}

function minificarTokens(codigo) {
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

export function minificarEnlazado(codigo, cabeceras, manifiesto) {
  const partes = [];
  let desde = 0;
  for (const { original } of cabeceras) {
    const indice = codigo.indexOf(original, desde);
    if (indice < 0 || codigo.split(original).length !== 2) {
      throw new Error(`cabecera ausente o repetida: ${original}`);
    }
    partes.push(minificarTokens(codigo.slice(desde, indice)));
    desde = indice + original.length;
  }
  partes.push(minificarTokens(codigo.slice(desde)));
  const resultado = `${manifiesto}${partes.join("")}`;
  const antes = huellasTokens(codigo);
  const despues = huellasTokens(resultado);
  if (antes.length !== despues.length || antes.some((token, i) => token !== despues[i])) {
    throw new Error("la compactación del bundle cambió la huella de tokens");
  }
  if (resultado.split(manifiesto).length !== 2) throw new Error(`manifiesto ausente o repetido: ${manifiesto}`);
  return resultado;
}

export function minificar(codigo) {
  const mangleado = renombrarLocales(codigo);
  const minificado = minificarTokens(mangleado);
  const original = huellasTokens(mangleado);
  const resultado = huellasTokens(minificado);
  if (original.length !== resultado.length || original.some((token, i) => token !== resultado[i])) {
    let indice = 0;
    while (indice < original.length && original[indice] === resultado[indice]) indice++;
    throw new Error(
      `la huella de tokens cambió en ${indice}: ${JSON.stringify(original.slice(Math.max(0, indice - 2), indice + 3))} → ` +
        JSON.stringify(resultado.slice(Math.max(0, indice - 2), indice + 3)),
    );
  }
  return minificado;
}

/** Huella de tokens: dos fuentes con la misma huella son el mismo programa. */
function huellasTokens(codigo) {
  const tokens = tokenizeJs(codigo).filter((t) => t.k !== "eof");
  return tokens.map((t, i) => {
    const saltoAsi = i > 0 && hayQueGuardarSalto(tokens[i - 1], t) ? "asi:" : "";
    if (t.k === "num") return `${saltoAsi}num:${t.n}`;
    if (t.k === "str") return `${saltoAsi}str:${t.s}`;
    if (t.k === "tmpl") {
      return `${saltoAsi}tmpl:${JSON.stringify(t.parts?.map((p) => (p.t === "str" ? p.s : p.toks.map((x) => x.raw).join(" "))))}`;
    }
    return `${saltoAsi}${t.k}:${t.raw}`;
  });
}

function huella(codigo) {
  return huellasTokens(codigo).join(" ");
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
  const mangleado = renombrarLocales(fuente);
  const min = minificarTokens(mangleado);
  const antes = Buffer.byteLength(fuente);
  const despues = Buffer.byteLength(min);
  const g1 = zlib.gzipSync(Buffer.from(fuente), { level: 9 }).length;
  const g2 = zlib.gzipSync(Buffer.from(min), { level: 9 }).length;
  console.log(`${path.basename(archivo)}: ${kiB(antes)} → ${kiB(despues)} (-${(100 * (1 - despues / antes)).toFixed(1)}%)`);
  console.log(`  con gzip: ${kiB(g1)} → ${kiB(g2)} (-${(100 * (1 - g2 / g1)).toFixed(1)}%)`);
  const mismaHuella = huella(mangleado) === huella(min);
  const runA = ejecutaEnVm(fuente);
  const runB = ejecutaEnVm(min);
  console.log(`  huella tras renombrar variables locales: ${mismaHuella ? "idéntica" : "DISTINTA"}`);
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
