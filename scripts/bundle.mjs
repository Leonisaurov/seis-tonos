/**
 * Empaquetador de módulos: convierte el árbol de módulos que produce
 * `scripts/build-client.mjs` (`rt/*.js` + `app/*.js` + `page.js`) en **un solo
 * archivo de JavaScript clásico**, sin minificar y sin dependencias nuevas.
 *
 * La forma del resultado es siempre la misma: una IIFE por módulo, en orden de
 * dependencias, dentro de un envoltorio que no deja ni un nombre suelto. Cada
 * `import` se convierte en una destrucción del objeto que devolvió el módulo del
 * que viene, y cada `export` en una clave de ese objeto:
 *
 *     // antes                                          // después
 *     import { LuaError } from "./lexer.js";   →   const { LuaError } = mod_rt_lexer;
 *     export function boot() {}                →   function boot() {}   +   return { boot }
 *     export { LuaExit } from "./luaExit.js";  →   return { LuaExit: mod_rt_luaExit.LuaExit }
 *
 * Con un solo archivo la página hace una sola petición, y basta un `?v=` para
 * cachearla entera: ya no existe el riesgo de mezclar un `page.js` nuevo con un
 * `rt/luaHost.js` viejo.
 *
 * Aquí no se approxima nada. Si un módulo importa algo que no resuelve, o pide
 * un nombre que el otro módulo no exporta, o `exporta` un nombre que no existe,
 * o el lenguaje asoma en una forma que este archivo no entiende (`import * as`,
 * `import x from`, `export default`), se lanza `BundleError` con el nombre del
 * módulo y quien llama no escribe el bundle. Lo mismo con los círculos: una IIFE
 * por módulo en orden lineal no los puede servir, y enlazarlos a medias sería
 * peor que negarse.
 */

import path from "node:path";

export class BundleError extends Error {}

/** Cabecera completa que permite validar cada módulo antes de compactar el bundle. */
export const header = (id) => `/* ${id} */`;

const compactIds = [
  "rt/lexer.js", "rt/luaValues.js", "rt/luaNum.js", "rt/luaOps.js", "rt/luaAux.js",
  "rt/luaPattern.js", "rt/luaString.js", "rt/luaTable.js", "rt/luaExit.js", "rt/luaLibs.js",
  "rt/stdlib.js", "rt/luaHost.js", "rt/parser.js", "rt/interp.js", "rt/domLib.js", "rt/boot.js",
  "app/barrido.js", "app/partitura.js", "app/ritmo.js", "app/teclas.js", "page.js",
];
const compactHeaders = new Map(compactIds.map((id, i) => [id, `/*${String.fromCharCode(97 + i)}*/`]));

export function compactHeader(id) {
  const marker = compactHeaders.get(id);
  if (!marker) throw new BundleError(`no hay una cabecera compacta para el módulo ${id}`);
  return marker;
}

export function compactManifest(ids) {
  if (new Set(ids).size !== ids.length) throw new BundleError("el manifiesto repite un ID de módulo");
  return `/*${ids.map((id) => compactHeader(id).slice(2, -2)).join("")}*/`;
}

/** `rt/luaHost.js` → `mod_rt_luaHost`: el nombre de su objeto dentro del bundle. */
export const holder = (id) => "mod_" + id.replace(/\.js$/, "").replace(/[^A-Za-z0-9]+/g, "_");

/** `./rt/boot.js?v=1` desde `page.js` → `rt/boot.js`; nil si no es una ruta propia. */
export function resolveId(fromId, specifier) {
  const clean = String(specifier).split("?")[0].split("#")[0];
  if (!clean.startsWith(".")) return null; // rutas de paquete: esto no las enlaza
  return path.posix.normalize(path.posix.join(path.posix.dirname(fromId), clean));
}

// ------------------------------------------------------------------- escaneo

/**
 * Copia del texto con comentarios, cadenas y expresiones regulares convertidos
 * en espacios: misma longitud, mismas líneas. Las sentencias se buscan sobre
 * esta copia y el texto que se conserva sale del original, así que ni un
 * comentario ni una cadena con la palabra `export` engañan al empaquetador.
 *
 * Lo de las expresiones regulares es un heurístico por el último carácter
 * significativo: `/` abre un patrón salvo después de valor.
 */
function mask(src) {
  const out = src.split("");
  const blank = (from, to) => {
    for (let i = Math.max(from, 0); i < Math.min(to, out.length); i++) {
      if (out[i] !== "\n") out[i] = " ";
    }
  };
  let i = 0;
  let prev = "";
  while (i < src.length) {
    const c = src[i];
    const n = src[i + 1];
    if (c === "/" && n === "/") {
      const j = src.indexOf("\n", i);
      const to = j < 0 ? src.length : j;
      blank(i, to);
      i = to;
      continue;
    }
    if (c === "/" && n === "*") {
      const j = src.indexOf("*/", i + 2);
      const to = j < 0 ? src.length : j + 2;
      blank(i, to);
      i = to;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      let j = i + 1;
      while (j < src.length) {
        if (src[j] === "\\") { j += 2; continue; }
        if (src[j] === c) { j++; break; }
        j++;
      }
      blank(i, j);
      prev = c;
      i = j;
      continue;
    }
    if (c === "/" && (prev === "" || "(,=:[!&|?{};+-*%<>~^\n".includes(prev))) {
      let j = i + 1;
      let clase = false;
      let cerrado = false;
      while (j < src.length) {
        const d = src[j];
        if (d === "\\") { j += 2; continue; }
        if (d === "\n") break; // no era un patrón: era una división
        if (d === "[") clase = true;
        else if (d === "]") clase = false;
        else if (d === "/" && !clase) { cerrado = true; j++; break; }
        j++;
      }
      if (cerrado) blank(i, j);
      prev = "/";
      i = cerrado ? j : i + 1;
      continue;
    }
    if (!/\s/.test(c)) prev = c;
    i++;
  }
  return out.join("");
}

/**
 * Nombres que el cuerpo deja visibles, para saber si un `export { x }` tiene a
 * quién señalar: declaraciones y destructuraciones (así entran también los
 * nombres que llegan de otro módulo). Se busca sobre la copia sin cadenas ni
 * comentarios, y sin anclar al principio de la línea: una declaración que
 * comparte línea con el cierre de un comentario también declara su nombre.
 * Aproxima, y en el único sentido que molesta: negar en vez de escribir un
 * bundle roto.
 */
function declarations(src) {
  const flat = mask(src);
  const names = new Set();
  const one = (s) => { if (s && /^[A-Za-z0-9_$]+$/.test(String(s).trim())) names.add(String(s).trim()); };
  for (const m of flat.matchAll(/\b(?:function\s*\*?|class)\s+([A-Za-z0-9_$]+)/g)) one(m[1]);
  for (const m of flat.matchAll(/\b(?:const|let|var)\s+([A-Za-z0-9_$]+)/g)) one(m[1]);
  for (const m of flat.matchAll(/\b(?:const|let|var)\s*\{([^}]*)\}/g)) {
    for (const part of m[1].split(",")) {
      const bits = part.split(/\s*(?:as|:)\s*/);
      one(bits.length > 1 ? bits[1] : bits[0]);
    }
  }
  for (const m of flat.matchAll(/\b(?:const|let|var)\s*\[([^\]]*)\]/g)) {
    for (const part of m[1].split(",")) one(part.split("=")[0]);
  }
  for (const m of flat.matchAll(/,\s*([A-Za-z0-9_$]+)\s*=/g)) one(m[1]); // `const a = 1, b = 2`
  return names;
}

/** `{ LuaError, LuaTable as Table }` → `[{ name: "LuaError", local: "LuaError" }, …]`. */
function parseSpecs(clause, id, keyword) {
  const specs = [];
  for (const raw of clause.split(",")) {
    const piece = raw.trim();
    if (!piece) continue;
    const m = piece.match(/^([A-Za-z0-9_$]+)(?:\s+as\s+([A-Za-z0-9_$]+))?$/);
    if (!m) {
      throw new BundleError(`${id}: ${keyword} no entiende «${piece}» en la lista de nombres`);
    }
    specs.push({ name: m[1], local: m[2] ?? m[1] });
  }
  return specs;
}

/** La línea entera del original, para los mensajes de error. */
const lineAt = (src, index) => {
  const from = src.lastIndexOf("\n", index) + 1;
  const to = src.indexOf("\n", index);
  return src.slice(from, to < 0 ? src.length : to).trim().slice(0, 78);
};

/**
 * Lee un módulo. Devuelve:
 *  · `body`: el texto sin `import` ni `export`, con los comentarios intactos;
 *  · `imports`: `[{ from, specs: [{ name, local }] }]`;
 *  · `exports`: `[{ name, local, from|null }]` — `name` es el nombre público.
 */
function parseModule(id, src) {
  const flat = mask(src);
  const imports = [];
  const exports = [];
  const chunks = [];
  const re = /^[ \t]*(import|export)\b/gm;
  let cursor = 0;
  let m;
  while ((m = re.exec(flat))) {
    const keyword = m[1];
    const start = m.index + m[0].length - keyword.length;
    const after = flat.slice(start + keyword.length);
    chunks.push(src.slice(cursor, start));
    cursor = start;

    // export function|class|const|let|var: se queda la declaración, sin la palabra.
    if (keyword === "export" && !/^\s*\{/.test(after)) {
      const decl = after.match(/^\s+(function|class|const|let|var)\b\s*\*?\s*([A-Za-z0-9_$])?/);
      if (!decl || after.match(/^\s+(\w+)/)[1] === "default") {
        throw new BundleError(`${id}: exportación con forma inesperada en «${lineAt(src, start)}»`);
      }
      const kind = decl[1];
      if (kind === "function" || kind === "class") {
        const nombre = after.match(/^\s+(?:function\s*\*?|class)\s+([A-Za-z0-9_$]+)/);
        if (!nombre) throw new BundleError(`${id}: exporta un ${kind} sin nombre`);
        exports.push({ name: nombre[1], local: nombre[1], from: null });
      } else {
        const semi = flat.indexOf(";", start);
        const end = semi < 0 ? flat.length : semi;
        const lista = flat.slice(start + keyword.length, end).replace(/^\s*(const|let|var)\s+/, "");
        for (const part of splitTop(lista)) {
          const nombre = part.match(/^\s*([A-Za-z0-9_$]+)/);
          if (!nombre) throw new BundleError(`${id}: no lee el nombre exportado en «${part.trim()}»`);
          exports.push({ name: nombre[1], local: nombre[1], from: null });
        }
      }
      chunks.push("");
      cursor = start + keyword.length + (after.match(/^\s+/)?.[0].length ?? 0);
      continue;
    }

    if (!/^\s*\{/.test(after)) {
      throw new BundleError(
        `${id}: el empaquetador sólo maneja listas nombradas; en «${lineAt(src, start)}» hay ` +
          `un ${keyword} con otra forma (import por defecto, \`import * as\`, \`export default\`…)`,
      );
    }
    const open = flat.indexOf("{", start);
    const close = flat.indexOf("}", open);
    if (close < 0) throw new BundleError(`${id}: lista de ${keyword} sin cerrar en «${lineAt(src, start)}»`);
    const semi = flat.indexOf(";", close);
    if (semi < 0) throw new BundleError(`${id}: sentencia ${keyword} sin punto y coma en «${lineAt(src, start)}»`);
    const clause = src.slice(open + 1, close);
    const tail = src.slice(close + 1, semi); // la ruta está en las comillas: toca el original
    const from = tail.match(/from\s+"([^"]+)"/);
    if (tail.trim() && !from) {
      throw new BundleError(`${id}: no entiende el final de «${lineAt(src, start)}» (${keyword})`);
    }
    const specs = parseSpecs(clause, id, keyword);

    if (!from) {
      // export { a, b as c };  →  nombre público `a` y `c`, enlaces locales `a` y `b`.
      for (const s of specs) exports.push({ name: s.local, local: s.name, from: null });
      chunks.push("");
    } else if (keyword === "export") {
      // export { a } from "./otro.js";  →  pasa a la lista de salida, no al cuerpo.
      for (const s of specs) exports.push({ name: s.local, local: s.name, from: from[1] });
      chunks.push("");
    } else {
      imports.push({ from: from[1], specs });
      const target = resolveId(id, from[1]);
      const names = specs.map((s) => (s.name === s.local ? s.name : `${s.name}: ${s.local}`));
      chunks.push(names.length ? `const { ${names.join(", ")} } = ${target ? holder(target) : `«${from[1]}»`};` : "");
    }
    cursor = semi + 1;
  }
  chunks.push(src.slice(cursor));
  const body = chunks
    .join("")
    .replace(/\n[ \t]*\n([ \t]*\n)+/g, "\n\n") // los huecos que deja despojar tipos
    .replace(/[ \t]+$/gm, "")
    .trim();
  return { id, body, imports, exports, declared: declarations(body) };
}

/** Divide por comas de nivel cero. */
function splitTop(text) {
  const out = [];
  let depth = 0;
  let piece = "";
  for (const c of text) {
    if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) depth--;
    if (c === "," && depth === 0) { out.push(piece); piece = ""; continue; }
    piece += c;
  }
  out.push(piece);
  return out;
}

// ------------------------------------------------------------------ el enlace

/**
 * @param {{ modules: Map<string,string>|Record<string,string>, entry: string, banner?: string, recorta?: (cuerpo: string, id: string) => string }} opciones
 * @returns {{ code: string, order: string[], modules: Map<string, object>, sobrantes: string[] }}
 */
export function bundle({ modules, entry, banner = "", recorta = null }) {
  const sources = modules instanceof Map ? modules : new Map(Object.entries(modules));
  if (!sources.has(entry)) {
    throw new BundleError(`no existe la entrada «${entry}» entre los módulos: ${[...sources.keys()].sort().join(", ")}`);
  }

  const parsed = new Map();
  for (const [id, src] of sources) parsed.set(id, parseModule(id, src));

  const depIds = (mod) => {
    const out = [];
    for (const spec of [...mod.imports.map((i) => i.from), ...mod.exports.filter((e) => e.from).map((e) => e.from)]) {
      const target = resolveId(mod.id, spec);
      if (!target) {
        throw new BundleError(
          `${mod.id}: importa «${spec}», que no es una ruta relativa; el bundle sólo enlaza módulos del paquete`,
        );
      }
      if (!parsed.has(target)) {
        throw new BundleError(
          `${mod.id}: importa «${spec}» y no hay ese módulo en el paquete (están: ${[...parsed.keys()].sort().join(", ")})`,
        );
      }
      if (!out.includes(target)) out.push(target);
    }
    return out;
  };

  // Los importadores, para poder nombrar al culpable en cada error.
  for (const mod of parsed.values()) mod.deps = depIds(mod);

  // Que cada nombre pedido esté entre los que ofrece el módulo de origen.
  const offered = (mod) => new Set(mod.exports.map((e) => e.name));
  for (const mod of parsed.values()) {
    for (const imp of mod.imports) {
      const target = parsed.get(resolveId(mod.id, imp.from));
      const names = offered(target);
      for (const s of imp.specs) {
        if (!names.has(s.name)) {
          throw new BundleError(
            `${mod.id}: pide «${s.name}» a ${target.id}, y ${target.id} no lo exporta ` +
              `(exporta: ${[...names].sort().join(", ") || "nada"})`,
          );
        }
      }
    }
    for (const e of mod.exports) {
      if (e.from) {
        const target = parsed.get(resolveId(mod.id, e.from));
        if (!offered(target).has(e.local)) {
          throw new BundleError(`${mod.id}: reexporta «${e.local}» desde ${target.id}, y ${target.id} no lo exporta`);
        }
      } else if (!mod.declared.has(e.local)) {
        throw new BundleError(`${mod.id}: exporta «${e.local}» y no lo encuentra: no lo declara ni le llega de ningún import`);
      }
    }
  }

  const usados = new Map([...parsed.keys()].map((id) => [id, new Set()]));
  for (const mod of parsed.values()) {
    for (const imp of mod.imports) {
      const target = parsed.get(resolveId(mod.id, imp.from));
      for (const spec of imp.specs) usados.get(target.id).add(spec.name);
    }
  }
  let propagados;
  do {
    propagados = false;
    for (const mod of parsed.values()) {
      for (const exp of mod.exports) {
        if (!exp.from || !usados.get(mod.id).has(exp.name)) continue;
        const target = parsed.get(resolveId(mod.id, exp.from));
        const nombres = usados.get(target.id);
        if (!nombres.has(exp.local)) {
          nombres.add(exp.local);
          propagados = true;
        }
      }
    }
  } while (propagados);
  for (const [id, mod] of parsed) {
    mod.exports = mod.exports.filter((exp) => usados.get(id).has(exp.name));
  }

  // Orden de dependencias, con los círculos a la vista.
  const order = [];
  const state = new Map();
  const stack = [];
  (function visit(id) {
    if (state.get(id) === "done") return;
    if (state.get(id) === "open") {
      throw new BundleError(`dependencias circulares: ${[...stack, id].slice(stack.indexOf(id)).join(" → ")}`);
    }
    state.set(id, "open");
    stack.push(id);
    for (const dep of parsed.get(id).deps) visit(dep);
    stack.pop();
    state.set(id, "done");
    order.push(id);
  })(entry);

  const sobrantes = [...parsed.keys()].filter((id) => !order.includes(id));

  // El texto: una IIFE por módulo, en orden, y la entrada ejecutándose al final.
  const lines = [];
  if (banner) lines.push(banner, "");
  lines.push("(function () {", '"use strict";', "");
  for (const id of order) {
    const mod = parsed.get(id);
    // `recorta` se aplica **después** de analizar el módulo: el enlazado necesita
    // leer los `import`/`export` con su forma original, y si el cuerpo llega
    // recortado ya no los entiende. Así el armazón (la cabecera del módulo y su
    // IIFE) queda intacto y lo único comprimido es lo de dentro.
    const cuerpo = recorta ? recorta(mod.body, id) : mod.body;
    lines.push(header(id));
    if (id === entry) {
      lines.push("/* la entrada: no exporta nada, arranca los programas */");
      lines.push("(function () {");
      lines.push(cuerpo);
      lines.push("})();", "");
      continue;
    }
    lines.push(`const ${holder(id)} = (function () {`);
    lines.push(cuerpo);
    const entries = mod.exports.map((e) => {
      if (e.from) return `  ${e.name}: ${holder(resolveId(id, e.from))}.${e.local},`;
      return e.name === e.local ? `  ${e.name},` : `  ${e.name}: ${e.local},`;
    });
    lines.push("", "return {", ...(entries.length ? entries : ["  /* sin exportaciones */"]), "};", "})();", "");
  }
  lines.push("})();", "");

  return { code: lines.join("\n"), order, modules: parsed, sobrantes, entry };
}
