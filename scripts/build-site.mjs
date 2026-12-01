import fs from "node:fs";
import path from "node:path";
import { Interpreter } from "../src/interp.ts";
import { fromBytes } from "../src/lexer.ts";

/**
 * Renderiza la página con Lua y la deja como HTML estático en `site/`,
 * junto con los WAV. Sirve para publicarla en GitHub Pages sin servidor.
 *
 * Uso: node scripts/build-site.mjs
 */
const root = path.resolve(import.meta.dirname, "..");
const luaDir = path.join(root, "lua");
const out = path.join(root, "site");

const files = {};
for (const name of fs.readdirSync(luaDir).filter((f) => f.endsWith(".lua"))) {
  files[name] = fs.readFileSync(path.join(luaDir, name), "utf8");
}

// `node scripts/build-site.mjs` publica la versión estática (sin una línea de
// JavaScript, como siempre). Con `--js` se exporta también el paquete
// traducido de client/*.lua, que hay que haber generado antes con
// `node scripts/build-client.mjs`.
const withJs = process.argv.includes("--js");
if (withJs && !fs.existsSync(path.join(root, "public", "lua", "page.js"))) {
  console.error("✗ falta public/lua: ejecuta antes node scripts/build-client.mjs");
  process.exit(1);
}

const interp = new Interpreter();
interp.loader = (name) => files[name] ?? null;
interp.env = withJs ? {} : { SEIS_TONOS_STATIC: "1" };
const page = interp.loadChunk(files["page.lua"])[0];
const html = fromBytes(interp.stringify(interp.callValue(interp.index(page, "render"), [])[0]));

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, "audio"), { recursive: true });
fs.writeFileSync(path.join(out, "index.html"), html);
fs.writeFileSync(path.join(out, ".nojekyll"), "");

for (const f of fs.readdirSync(path.join(root, "public", "audio"))) {
  if (f.endsWith(".wav")) {
    fs.copyFileSync(path.join(root, "public", "audio", f), path.join(out, "audio", f));
  }
}

// `og:image` apunta a /seis-tonos/og.png (páginas servidas bajo ese prefijo).
for (const f of ["og.png", "favicon.svg"]) {
  const p = path.join(root, "public", f);
  if (fs.existsSync(p)) fs.copyFileSync(p, path.join(out, f));
}

if (withJs) {
  const copy = (from, dest) => {
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
      const a = path.join(from, entry.name);
      const b = path.join(dest, entry.name);
      if (entry.isDirectory()) copy(a, b);
      else fs.copyFileSync(a, b);
    }
  };
  copy(path.join(root, "public", "lua"), path.join(out, "lua"));
}

const scripts = (html.match(/<script/gi) || []).length;
console.log(
  `site/index.html ${html.length} bytes, ${fs.readdirSync(path.join(out, "audio")).length} WAV, ` +
    `${withJs ? "con Lua traducido a JS" : "sin JavaScript"} (${scripts} <script>)`,
);
