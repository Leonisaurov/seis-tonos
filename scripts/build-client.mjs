/**
 * Traduce los programas de `client/*.lua` a JavaScript y deja en `public/lua/`
 * lo que necesita la página para ejecutarlos: el JS generado, el mundo de
 * valores (`LuaHost` y la librería estándar) y el arranque.
 *
 * Lo que NO va al navegador a propósito: `parser.ts` (el analizador) y
 * `interp.ts` (el walk-AST). El programa ya viene traducido; si algún día
 * aparecen esos archivos en `public/lua/`, el script falla.
 *
 * Uso: node scripts/build-client.mjs
 * Escribe además `lua/runtime.lua`, que es cómo la página se entera de que
 * existe el paquete y cómo se llama (con su hash para el caché).
 */

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { pathToFileURL } from "node:url";
import { stripTypeScriptTypes } from "node:module";
import { transpile, EmitError } from "../src/emit.ts";

const root = path.resolve(import.meta.dirname, "..");
const clientDir = path.join(root, "client");
const outDir = path.join(root, "public", "lua");
const rtDir = path.join(outDir, "rt");
const appDir = path.join(outDir, "app");

const ENTRIES = ["boot.ts", "domLib.ts", "luaHost.ts"];
const FORBIDDEN = ["parser", "interp", "worker", "luaSources", "emit"];  // "worker" ya no existe: si vuelve, tampoco viaja

/** `./x.ts` → `./x.js` en el texto ya despojado de tipos. */
function rewrite(code) {
  return code.replace(/(\bfrom\s+")(\.\/[A-Za-z0-9_-]+)\.ts(")/g, "$1$2.js$3");
}

function strip(file) {
  const source = fs.readFileSync(path.join(root, "src", file), "utf8");
  return stripTypeScriptTypes(source, { mode: "strip" });
}

// ------------------------------------------------- cierre del mundo de valores

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(rtDir, { recursive: true });
fs.mkdirSync(appDir, { recursive: true });

const queue = [...ENTRIES];
const seen = new Set();
const shipped = [];
/** Código despojado de cada módulo, antes de escribir las referencias. */
const limpio = new Map();

while (queue.length) {
  const file = queue.shift();
  if (seen.has(file)) continue;
  seen.add(file);
  const stem = file.replace(/\.ts$/, "");
  if (FORBIDDEN.includes(stem)) {
    console.error(`✗ el navegador no debería recibir ${file} (analizador o walk-AST)`);
    process.exit(1);
  }
  const code = strip(file);
  limpio.set(`${stem}.js`, code);
  for (const m of code.matchAll(/from\s+"\.\/([A-Za-z0-9_.-]+)\.ts"/g)) {
    if (fs.existsSync(path.join(root, "src", `${m[1]}.ts`))) queue.push(`${m[1]}.ts`);
  }
}

// El identificador de la compilación va en la consulta de cada import: así el
// navegador no puede mezclar un `page.js` nuevo con un `rt/luaHost.js` viejo.
const id = crypto
  .createHash("sha256")
  .update([...limpio.keys()].sort().map((k) => limpio.get(k)).join("|"))
  .digest("hex")
  .slice(0, 10);

for (const [name, code] of limpio) {
  const out = rewrite(code).replace(/from "(\.\/[A-Za-z0-9_.-]+\.js)"/g, `from "$1?v=${id}"`);
  fs.writeFileSync(path.join(rtDir, name), out);
  const bytes = Buffer.byteLength(out);
  shipped.push({ name: `rt/${name}`, bytes });
  if (FORBIDDEN.includes(name.replace(/\.js$/, ""))) {
    console.error(`✗ el navegador no debería recibir ${name} (analizador o walk-AST)`);
    process.exit(1);
  }
}

// -------------------------------------------------------- los programas Lua

const programs = [];
if (fs.existsSync(clientDir)) {
  for (const name of fs.readdirSync(clientDir).filter((f) => f.endsWith(".lua")).sort()) {
    const source = fs.readFileSync(path.join(clientDir, name), "utf8");
    let js;
    try {
      js = transpile(source, { chunkName: name });
    } catch (err) {
      if (err instanceof EmitError) {
        console.error(`✗ ${name}: ${err.message}${err.line ? ` (línea ${err.line})` : ""}`);
        process.exit(1);
      }
      throw err;
    }
    const stem = name.replace(/\.lua$/, "");
    fs.writeFileSync(path.join(appDir, `${stem}.js`), js);
    shipped.push({ name: `app/${stem}.js`, bytes: Buffer.byteLength(js) });
    programs.push(stem);
  }
}

if (!programs.length) {
  console.error("✗ no hay nada en client/*.lua que traducir");
  process.exit(1);
}

// -------------------------------------------------------------- el arranque

const entry = [
  "/* Generado por scripts/build-client.mjs — no editar a mano. */",
  `import { boot } from "./rt/boot.js?v=${id}";`,
  ...programs.map((p, i) => `import { main as p${i} } from "./app/${p}.js";`),
  `boot([`,
  ...programs.map((p, i) => `  { name: ${JSON.stringify(p)}, main: p${i} },`),
  `]);`,
  "",
].join("\n");
fs.writeFileSync(path.join(outDir, "page.js"), entry);
shipped.push({ name: "page.js", bytes: Buffer.byteLength(entry) });

// El hash es el de todo el paquete: cambia solo si cambia algo servido.
const hash = crypto.createHash("sha256");
for (const f of [...shipped].sort((a, b) => (a.name < b.name ? -1 : 1))) {
  hash.update(fs.readFileSync(path.join(outDir, f.name)));
}
const digest = hash.digest("hex").slice(0, 10);

// --------------------------------------------------------- runtime.lua

const total = shipped.reduce((n, f) => n + f.bytes, 0);
const luaFiles = shipped
  .map((f) => `    "${f.name}",`)
  .join("\n");
const runtime = `--[[
  Generado por scripts/build-client.mjs — no editar a mano.
  Lo que hay que saber del paquete JavaScript de la página: dónde está, cómo se
  llama y qué programas de client/*.lua lleva. Si este archivo no existe, la
  página se queda como estaba: HTML y CSS, sin una línea de JavaScript.
]]
return {
  entry = "lua/page.js",
  hash = "${digest}",
  bytes = ${total},
  programs = {
${programs.map((p) => `    "${p}",`).join("\n")}
  },
  files = {
${luaFiles}
  },
}
`;
fs.writeFileSync(path.join(root, "lua", "runtime.lua"), runtime);

// ---------------------------------------------------------- comprobación

// Los módulos generados tienen que importar sin error: es un control de
// sintaxis del JS traducido antes de servirlo.
for (const p of programs) {
  const mod = await import(pathToFileURL(path.join(appDir, `${p}.js`)).href);
  if (typeof mod.main !== "function") {
    console.error(`✗ app/${p}.js no exporta main`);
    process.exit(1);
  }
}

console.log(`  ${programs.length} programas de Lua traducidos, ${shipped.length} archivos`);
console.log(`  public/lua ${total} bytes (${(total / 1024).toFixed(1)} KiB sin comprimir), hash ${digest}`);
console.log("  lua/runtime.lua escrito");
