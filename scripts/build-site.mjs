import fs from "node:fs";
import path from "node:path";
import { Interpreter } from "../src/interp.ts";
import { fromBytes } from "../src/lexer.ts";

/**
 * Renderiza las páginas del sitio con Lua y las deja como HTML estático en `site/`,
 * junto con los WAV. Sirve para publicarlas en GitHub Pages sin servidor.
 *
 * Uso: node scripts/build-site.mjs [--js]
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

// El sitio son tres archivos planos. Cada chunk exporta `render()`; `page.lua` es
// el cantonés (y el que presta la cabecera, los estilos y el armazón a los otros
// dos, que lo cargan con `dofile`). Se renderizan en intérpretes separados a
// propósito: si una página deja estado en el host, las otras no lo heredan.
const PAGINAS = [
  ["index.html", "indice.lua"],
  ["cantones.html", "page.lua"],
  ["guqin.html", "pagina-guqin.lua"],
];

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, "audio"), { recursive: true });
fs.writeFileSync(path.join(out, ".nojekyll"), "");

const paginas = [];
for (const [archivo, chunk] of PAGINAS) {
  if (!files[chunk]) {
    console.error(`✗ falta lua/${chunk} para ${archivo}`);
    process.exit(1);
  }
  const it = new Interpreter();
  it.loader = (name) => files[name] ?? null;
  it.env = withJs ? {} : { SEIS_TONOS_STATIC: "1" };
  const mod = it.loadChunk(files[chunk])[0];
  const html = fromBytes(it.stringify(it.callValue(it.index(mod, "render"), [])[0]));
  fs.writeFileSync(path.join(out, archivo), html);
  paginas.push([archivo, html]);
}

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

// Se informa por página: la promesa del sitio es que el modo estático no lleva
// JavaScript y el vivo lleva exactamente un archivo. Si una página se sale, eso
// es lo que hay que ver, no un total.
const wavs = fs.readdirSync(path.join(out, "audio")).filter((f) => f.endsWith(".wav")).length;
for (const [archivo, doc] of paginas) {
  const scripts = (doc.match(/<script/gi) || []).length;
  console.log(
    `  ${archivo.padEnd(14)} ${String(doc.length).padStart(7)} bytes · ${scripts} <script> · ` +
      `${(doc.match(/<audio|<iframe/g) || []).length} reproductores`,
  );
}
console.log(
  `site/: ${paginas.length} páginas, ${wavs} WAV, ` +
    `${withJs ? "con Lua traducido a JS" : "sin JavaScript"}`,
);
