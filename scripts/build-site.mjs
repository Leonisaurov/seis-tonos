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

const interp = new Interpreter();
interp.loader = (name) => files[name] ?? null;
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

console.log(`site/index.html ${html.length} bytes, ${fs.readdirSync(path.join(out, "audio")).length} WAV`);
