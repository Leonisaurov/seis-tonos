import fs from "node:fs";
import path from "node:path";
import { Interpreter } from "../src/interpServer.ts";
import { fromBytes } from "../src/lexer.ts";

/**
 * Renderiza las páginas del sitio con Lua y las deja como HTML estático en `site/`,
 * junto con los WAV. Sirve para publicarlas en GitHub Pages sin servidor.
 *
 * Uso: node scripts/build-site.mjs [--js] [--native]
 */
const root = path.resolve(import.meta.dirname, "..");
const luaDir = path.join(root, "lua");
const out = path.join(root, "site");
const withNative = process.argv.includes("--native");
const nativeSource = path.join(root, "public", "native-lua");
const nativeFiles = [
  "lua-web.mjs",
  "lua-web.wasm",
  "demo.so",
  "lua-input.mjs",
  "lua-worker.mjs",
  "lua-worker-client.mjs",
  "demo.html",
  "demo.css",
  "demo.js",
  "LUA_LICENSE.txt",
  "EMSCRIPTEN_LICENSE.txt",
  "MUSL_COPYRIGHT.txt",
  "LLVM_COMPILER_RT_LICENSE.txt",
];

function copyTree(from, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const sourcePath = path.join(from, entry.name);
    const destinationPath = path.join(dest, entry.name);
    if (entry.isDirectory()) copyTree(sourcePath, destinationPath);
    else fs.copyFileSync(sourcePath, destinationPath);
  }
}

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
if (withNative && !fs.existsSync(path.join(root, "public", "native-lua", "lua-worker-client.mjs"))) {
  console.error("✗ falta public/native-lua: ejecuta antes node scripts/build-native-lua.mjs");
  process.exit(1);
}
if (withNative && !process.argv.includes("--js")) {
  console.error("✗ --native requiere --js para generar el sitio vivo");
  process.exit(1);
}
if (withNative) {
  const missing = nativeFiles.filter((name) => !fs.existsSync(path.join(nativeSource, name)));
  if (missing.length) {
    console.error(`✗ faltan assets nativos: ${missing.join(", ")}; ejecuta node scripts/build-native-lua.mjs`);
    process.exit(1);
  }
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
// `robots.txt` y el favicon viajan igual: sin ellos, el sitio publicado pierde
// una regla que el árbol sí tiene y el navegador pide un icono que no existe.
for (const f of ["og.png", "og-tonos.png", "og-guqin.png", "favicon.svg", "robots.txt"]) {
  const p = path.join(root, "public", f);
  if (fs.existsSync(p)) fs.copyFileSync(p, path.join(out, f));
  else if (f !== "robots.txt") console.error(`✗ falta public/${f}: la página lo referencia`);
}

// `sitemap.xml` sale de la misma lista de páginas que se acaba de escribir, así
// que nunca lista una página que no existe. Sin `lastmod`: el build es
// reproducible y una fecha de hoy cambiaría el archivo en cada ejecución.
const SITIO = "https://leonisaurov.github.io/seis-tonos/";
const sitemapEntries = paginas.map(([archivo]) => `  <url><loc>${SITIO}${archivo}</loc></url>`);
if (withNative) sitemapEntries.push(`  <url><loc>${SITIO}native-lua/demo.html</loc></url>`);
const urls = sitemapEntries.join("\n");
fs.writeFileSync(
  path.join(out, "sitemap.xml"),
  `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`,
);

// Las tipografías viajan con el sitio: sin esto, el navegador pediría las
// fuentes a Google, que es justo la dependencia externa que el proyecto evita.
{
  const origen = path.join(root, "public", "fonts");
  if (!fs.existsSync(origen)) {
    console.error("✗ falta public/fonts: las páginas enlazan sus tipografías");
  } else {
    fs.mkdirSync(path.join(out, "fonts"), { recursive: true });
    for (const f of fs.readdirSync(origen)) {
      if (f.endsWith(".woff2")) fs.copyFileSync(path.join(origen, f), path.join(out, "fonts", f));
    }
  }
}

if (withJs) {
  copyTree(path.join(root, "public", "lua"), path.join(out, "lua"));
}
if (withNative) {
  const nativeOutput = path.join(out, "native-lua");
  fs.mkdirSync(nativeOutput, { recursive: true });
  for (const name of nativeFiles) {
    fs.copyFileSync(path.join(nativeSource, name), path.join(nativeOutput, name));
  }
} else {
  fs.rmSync(path.join(out, "native-lua"), { recursive: true, force: true });
}

// Se informa por página: la promesa del sitio es que el modo estático no lleva
// JavaScript y el vivo lleva exactamente un archivo. Si una página se sale, eso
// es lo que hay que ver, no un total.
const wavs = fs.readdirSync(path.join(out, "audio")).filter((f) => f.endsWith(".wav")).length;
for (const [archivo, doc] of paginas) {
  const scripts = (doc.match(/<script/gi) || []).length;
  console.log(
    `  ${archivo.padEnd(14)} ${String(Buffer.byteLength(doc)).padStart(7)} bytes · ${scripts} <script> · ` +
      `${(doc.match(/<audio|<iframe/g) || []).length} reproductores`,
  );
}
console.log(
  `site/: ${paginas.length} páginas, ${wavs} WAV, ` +
    `${withJs ? "con Lua traducido a JS" : "sin JavaScript"}`,
);
