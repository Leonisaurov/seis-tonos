import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { gzipSync } from "node:zlib";
import { Interpreter } from "../src/interpServer.ts";
import { transpile, EmitError } from "../src/emit.ts";
import { fromBytes } from "../src/lexer.ts";
import { compactManifest, header } from "./bundle.mjs";

/**
 * Parse every Lua file, translate every client program, render the page in the
 * two modes and assert the basics.
 *
 * Two modes, because the page may or may not ship the JavaScript that
 * `scripts/build-client.mjs` generates from `client/*.lua`:
 *  · static (`SEIS_TONOS_STATIC=1`, how GitHub Pages is published): not a single
 *    `<script>` tag, six tone rows, twelve contours;
 *  · live: exactly one classic `<script defer>` pointing at the single bundled
 *    file `lua/page.js` (one request, not eighteen), no inline JS, no
 *    hand-written `on*=` handlers, and every module the bundle promises linked
 *    inside it.
 * Run: node scripts/check-lua.mjs
 */
const root = path.resolve(import.meta.dirname, "..");
const luaDir = path.join(root, "lua");
const clientDir = path.join(root, "client");
const audioDir = path.join(root, "public", "audio");
const pkgDir = path.join(root, "public", "lua");
const TOPE_GZIP_BYTES = 55_173;

const files = {};
for (const name of fs.readdirSync(luaDir).filter((f) => f.endsWith(".lua"))) {
  files[name] = fs.readFileSync(path.join(luaDir, name), "utf8");
}

let failures = 0;
const fail = (message) => {
  console.error(`  ✗ ${message}`);
  failures++;
};

const render = (chunk = "page.lua", env = {}) => {
  const interp = new Interpreter();
  interp.loader = (name) => files[name] ?? null;
  interp.env = env;
  const mod = interp.loadChunk(files[chunk])[0];
  return fromBytes(interp.stringify(interp.callValue(interp.index(mod, "render"), [])[0]));
};

// Las páginas del sitio. `page.lua` es el cantonés y presta el armazón a las
// otras dos; los tres archivos son planos a propósito (las rutas de audio son
// relativas y GitHub Pages sirve bajo `/seis-tonos/`).
const PAGINAS = [
  ["index.html", "indice.lua"],
  ["cantones.html", "page.lua"],
  ["guqin.html", "pagina-guqin.lua"],
];

// -------------------------------------------------- el Lua de la página

for (const [name, src] of Object.entries(files)) {
  try {
    const interp = new Interpreter();
    interp.loader = (file) => files[file] ?? null;
    // The optional Promise extension augments the J runtime in a separate chunk.
    // Execute both chunks in dependency order, without omitting either check.
    if (name === "jsrt-async.lua" || name === "jsrt-aurora-host.lua" || name === "jsrt-binary.lua") interp.loadChunk(files["jsrt.lua"], "jsrt.lua");
    if (name === "jsrt-aurora-host.lua") interp.loadChunk(files["jsrt-async.lua"], "jsrt-async.lua");
    interp.loadChunk(src, name);
    console.log(`  ✓ ${name} parses`);
  } catch (err) {
    fail(`${name}: ${err.message}`);
  }
}

// --------------------------------- los programas que van al navegador

const programs = fs.existsSync(clientDir)
  ? fs.readdirSync(clientDir).filter((f) => f.endsWith(".lua")).sort()
  : [];
for (const name of programs) {
  try {
    transpile(fs.readFileSync(path.join(clientDir, name), "utf8"), { chunkName: name, dynamicCompile: true });
    console.log(`  ✓ ${name} traduce a JavaScript`);
  } catch (err) {
    const where = err instanceof EmitError && err.line ? ` (línea ${err.line})` : "";
    fail(`${name}: ${err.message}${where}`);
  }
}

    const SOLO_CON_JS = [
      [/<script[^>]*><\/script>/g, ""], // client.head()
      [/\/\* -{6,} lo que s[oó]lo existe con los programas[\s\S]*?(?=<\/style>)/g, ""], // client.css()
      [/\s<button type="button" class="pplay"[^>]*>Sonar<\/button>/g, ""], // partitura
      [/\s<button type="button" class="rplay"[^>]*>Empezar<\/button>/g, ""], // el juego
      [/<p class="qin-tip">[\s\S]*?<\/p>/g, ""], // aviso de teclas
      [/<p><strong>Seis tonos del canton.s.<\/strong>[^<]*<\/p>/, "PIE"], // client.summary()
      // Sin los programas no hay `sound.play`: los 98 puntos y las notas quedan
      // `disabled`. Es la diferencia que se decidió aceptar (el guqin suena con
      // el paquete, no sin él), y sólo esa.
      [/(data-nota="audio\/qin-[^"]*") disabled/g, "$1"],
    ];
    const normalizar = (html) => {
      let s = html;
      for (const [re, destino] of SOLO_CON_JS) s = s.replace(re, destino);
      // El hueco que deja client.css() al no escribir nada no es una diferencia
      // de página: se colapsan los espacios antes de comparar.
      return s.replace(/\s+/g, " ");
    };
  
// ------------------------------------------------------------ las dos páginas

if (!failures) {
  const wavs = fs.existsSync(audioDir)
    ? fs.readdirSync(audioDir).filter((f) => f.endsWith(".wav"))
    : [];

  const staticHtml = render("page.lua", { SEIS_TONOS_STATIC: "1" });
  const liveHtml = render("page.lua");

  if (/<script/i.test(staticHtml)) fail("la versión estática lleva una etiqueta <script>");

  for (const [label, html] of [
    ["estática", staticHtml],
    ["con Lua traducido", liveHtml],
  ]) {
    const rows = (html.match(/class="tone"/g) || []).length;
    if (rows !== 6) fail(`${label}: se esperaban 6 filas de tono, hay ${rows}`);
    const contours = (html.match(/class="trace/g) || []).length;
    if (contours !== 12) fail(`${label}: se esperaban 12 contornos, hay ${contours}`);

    const bad = [...html.matchAll(/(?:d|cy|y1|y2)="([^"]*\s-\d{3,})"/g)];
    if (bad.length) fail(`${label}: coordenada sospechosa fuera del lienzo: ${bad[0][1]}`);

    // --- audio -------------------------------------------------------
    const srcs = [...html.matchAll(/(?:src|href|data-nota)="(?:\/|)?audio\/([^"]+)\.wav"/g)].map(
      (m) => `${m[1]}.wav`,
    );
    const missing = [...new Set(srcs)].filter((f) => !wavs.includes(f));
    if (missing.length) fail(`${label}: audio referenciado y ausente: ${missing.join(", ")}`);
    if (new Set(srcs).size !== 67) {
      fail(`${label}: se esperaban 67 pistas distintas, hay ${new Set(srcs).size}`);
    }
    const unused = wavs.filter((f) => !srcs.includes(f));
    if (unused.length) fail(`${label}: WAV sin usar en el documento: ${unused.join(", ")}`);

    // --- el guqin ----------------------------------------------------
    const hits = [...html.matchAll(/class="qin-hit[^"]*"[^>]*data-nota="audio\/qin-(\d+)-(\d+)\.wav"/g)];
    if (hits.length !== 98) fail(`${label}: se esperaban 98 zonas táctiles, hay ${hits.length}`);
    const pairs = new Set(hits.map((m) => `${m[1]}-${m[2]}`));
    if (pairs.size !== 49) fail(`${label}: se esperaban 49 notas distintas, hay ${pairs.size}`);
    for (let s = 1; s <= 7; s++) {
      for (let p = 1; p <= 7; p++) {
        if (!pairs.has(`${s}-${p}`)) fail(`${label}: falta la cuerda ${s} punto ${p}`);
      }
    }
    // Sin marcos: el sonido sale de `sound.play` con el WAV de `data-nota`. Si
    // vuelve un `<iframe>` es que alguien reintrodujo el camino sin JavaScript.
    const frames = (html.match(/<iframe\b/g) || []).length;
    if (frames !== 0) fail(`${label}: quedan ${frames} <iframe>; el guqin ya no suena sin JavaScript`);
    if (!/data-nota="audio\/qin-1-1\.wav"/.test(html)) {
      fail(`${label}: cada punto debe llevar su WAV en data-nota`);
    }

    console.log(`  ✓ página ${label}: ${html.length} bytes, ${rows} tonos, ${contours} contornos`);
  }

  // Cada WAV tiene que ser PCM de 16 bits a 22,05 kHz y sonar.
  for (const name of wavs) {
    const buf = fs.readFileSync(path.join(audioDir, name));
    const riff = buf.toString("latin1", 0, 4);
    const rate = buf.readUInt32LE(24);
    const bits = buf.readUInt16LE(34);
    if (riff !== "RIFF" || rate !== 22050 || bits !== 16) {
      fail(`${name}: cabecera inesperada (${riff}, ${rate} Hz, ${bits} bits)`);
      continue;
    }
    let peak = 0;
    for (let i = 44; i + 1 < buf.length; i += 2) {
      peak = Math.max(peak, Math.abs(buf.readInt16LE(i)));
    }
    if (peak < 3000) fail(`${name}: casi en silencio (pico ${peak})`);
    if (peak > 32767) fail(`${name}: recorta (pico ${peak})`);
  }
  if (!failures) console.log(`  ✓ ${wavs.length} WAV válidos, todos referenciados`);

  // ----------------------------------------------- presupuesto del reparto
  // El audio es lo único grande de la página y no lo toca el tope del bundle: si
  // alguien añade WAV sin quitar otros, esto es lo que avisa (67 y ~8,9 MB hoy).
  const totalWav = wavs.reduce((n, f) => n + fs.statSync(path.join(audioDir, f)).size, 0);
  if (wavs.length > 90) fail(`${wavs.length} WAV en public/audio (tope 90)`);
  if (totalWav > 12 * 1024 * 1024) {
    fail(`${(totalWav / 1048576).toFixed(1)} MiB de audio (tope 12 MiB)`);
  }
  if (!failures) {
    console.log(
      `  ✓ audio: ${wavs.length} WAV, ${(totalWav / 1048576).toFixed(1)} MiB ` +
        `(topes 90 archivos y 12 MiB)`,
    );
  }

  // ------------------------------------------------------------- og:image
  // Sin ella el enlace compartido sale sin imagen. Se comprueba el archivo real
  // (dimensiones leídas del IHDR) y que las dos páginas lo referencien.
  for (const [etiqueta, html] of [
    ["estática", staticHtml],
    ["con Lua traducido", liveHtml],
  ]) {
    const m = html.match(/<meta property="og:image" content="([^"]+)">/);
    if (!m) {
      fail(`${etiqueta}: falta og:image, compartir el enlace sale sin imagen`);
      continue;
    }
    if (!/^https:\/\//.test(m[1])) {
      fail(
        `${etiqueta}: og:image no es absoluta (${m[1]}): quien comparte el enlace no ` +
          "sabe bajo qué prefijo vive la página, y el prefijo lo decide el alojamiento",
      );
    }
    const archivo = path.join(root, "public", m[1].split("/").pop());
    if (!fs.existsSync(archivo)) {
      fail(`${etiqueta}: og:image apunta a ${m[1]} y no existe ${archivo} (npm run og)`);
      continue;
    }
    const buf = fs.readFileSync(archivo);
    if (buf.readUInt32BE(0) !== 0x89504e47) fail(`${etiqueta}: ${archivo} no es PNG`);
    const w = buf.readUInt32BE(16);
    const h = buf.readUInt32BE(20);
    if (w !== 1200 || h !== 630) {
      fail(`${etiqueta}: og:image es ${w}×${h}, se pide 1200×630 (1.91:1 de las tarjetas)`);
    }
    if (buf.length > 1024 * 1024) {
      fail(`${etiqueta}: og:image pesa ${(buf.length / 1024).toFixed(0)} KiB (tope 1 MiB)`);
    }
    if (!/<meta name="twitter:card" content="summary_large_image">/.test(html)) {
      fail(`${etiqueta}: twitter:card no es summary_large_image: la imagen saldría pequeña`);
    }
  }
  if (!failures) console.log("  ✓ tarjetas sociales 1200×630 y absolutas");
  // ------------------------------------------------- las tres páginas del sitio
  //
  // El índice y el guqin usan el mismo armazón que el cantonés, así que arrastran
  // las mismas reglas: sin una línea de JavaScript en el modo estático, un solo
  // `<script>` en el vivo, el mismo documento byte a byte por los demás, y el
  // mapa del sitio completo en las tres.
  const oidas = new Set();
  const imgs = new Set();
  for (const [archivo, chunk] of PAGINAS) {
    if (!files[chunk]) {
      fail(`falta lua/${chunk} (lo pide ${archivo})`);
      continue;
    }
    const fija = render(chunk, { SEIS_TONOS_STATIC: "1" });
    const viva = render(chunk);
    const etiquetas = (h) => (h.match(/<script\b[^>]*>/gi) || []);
    const scriptsFijas = etiquetas(fija);
    if (scriptsFijas.length) {
      fail(`${archivo}: el modo estático lleva ${scriptsFijas.length} <script>`);
    }
    const scriptsVivas = etiquetas(viva);
    if (scriptsVivas.length !== 1) {
      fail(`${archivo}: se espera una sola <script> en el modo vivo, hay ${scriptsVivas.length}`);
    } else if (!/lua\/page\.js\?v=[0-9a-f]+/.test(scriptsVivas[0])) {
      fail(`${archivo}: la <script> no apunta al paquete con versión: ${scriptsVivas[0]}`);
    }
    const enLinea = [...viva.matchAll(/<script\b[^>]*>(\s*\S[\s\S]*?)<\/script>/gi)]
      .filter((m) => m[1].trim().length);
    if (enLinea.length) fail(`${archivo}: JavaScript en línea (${enLinea[0][1].slice(0, 60)}…)`);
    const manejadores = [...viva.matchAll(/\son[a-z]+\s*=\s*"[^"]*"/gi)];
    if (manejadores.length) fail(`${archivo}: manejador ${manejadores[0][0]} en línea`);
    if (/(?:href|src|action|data)\s*=\s*"javascript:/i.test(viva)) {
      fail(`${archivo}: una URL javascript:`);
    }

    // Los tres enlaces del mapa, y cuál es la página actual.
    for (const [otro] of PAGINAS) {
      if (!fija.includes(`href="${otro}"`)) fail(`${archivo}: el menú no enlaza a ${otro}`);
    }
    // Sólo los enlaces: el selector `.nav-sitio a[aria-current="page"]` del CSS
    // también contiene el texto y contaría como un segundo marcado.
    const actuales = (fija.match(/<a\b[^>]*aria-current="page">/g) || []).length;
    if (actuales !== 1) fail(`${archivo}: ${actuales} enlaces marcados como página actual (se espera 1)`);

    // Cada título distinto: si dos páginas nacen con el mismo, el `<head>` se quedó
    // sin personalizar al partirlas.
    const titulo = (fija.match(/<title>([^<]*)<\/title>/) || [])[1] || "";
    if (!titulo) fail(`${archivo}: sin <title>`);
    if (oidas.has(titulo)) fail(`${archivo}: repite el título de otra página («${titulo}»)`);
    oidas.add(titulo);
    if (!/og:image/.test(fija)) fail(`${archivo}: sin og:image`);
    // Cada página, su imagen social: compartir el guqin no puede enseñar el
    // gráfico de los tonos. Se sigue la cadena imagen → archivo y se comprueba
    // tamaño y que ninguna repita la de otra página.
    const og = (fija.match(/<meta property="og:image" content="([^"]+)">/) || [])[1];
    if (og) {
      const nombre = og.split("/").pop();
      const rutaImg = path.join(root, "public", nombre);
      if (!fs.existsSync(rutaImg)) {
        fail(`${archivo}: og:image apunta a ${og} y falta public/${nombre} (npm run og)`);
        continue;
      }
      const buf = fs.readFileSync(rutaImg);
      imgs.add(nombre);
      const w = buf.readUInt32BE(16);
      const h = buf.readUInt32BE(20);
      if (w !== 1200 || h !== 630) fail(`${archivo}: ${nombre} es ${w}×${h}, se pide 1200×630`);
    }
    // Icóno, canonical y los dos `theme-color`: sin ellos el navegador pide un
    // favicon que no existe y la barra de Android se queda clara sobre página
    // oscura.
    if (!/<link rel="icon" href="favicon\.svg" type="image\/svg\+xml">/.test(fija)) {
      fail(`${archivo}: sin favicon SVG`);
    }
    // La tipografía se sirve desde el propio sitio (public/fonts): pedirla a
    // Google rompería la promesa de «copiar y servir en cualquier parte».
    if (/fonts\.googleapis\.com|fonts\.gstatic\.com/.test(fija)) {
      fail(`${archivo}: pide tipografías a Google en vez de servirlas con el sitio`);
    }
    if (!/fonts\/instrument-sans-latin\.woff2/.test(fija)) {
      fail(`${archivo}: el CSS no declara la tipografía autoalojada`);
    }
    if (!new RegExp(`<link rel="canonical" href="https://[^"]+/${archivo.replace(".", "\\.")}">`).test(fija)) {
      fail(`${archivo}: sin canonical a su propia URL`);
    }
    if (!/<meta name="theme-color" media="\(prefers-color-scheme: dark\)"/.test(fija)) {
      fail(`${archivo}: sin theme-color para el modo oscuro`);
    }

    // El marco accesible: un `<main>` y el enlace de salto que lleva a él.
    if (!/<a class="salto" href="#contenido">Saltar al contenido<\/a>/.test(fija)) {
      fail(`${archivo}: sin enlace de salto al contenido`);
    }
    if (!/<main id="contenido"/.test(fija)) fail(`${archivo}: sin <main id="contenido">`);
    // El chino va con `lang="zh"`: un lector con voz española no puede leerlo.
    const hanzi = [...fija.matchAll(/<span class="[^"]*hanzi[^"]*"[^>]*>/g)];
    for (const m of hanzi) {
      if (!/ lang="zh"/.test(m[0])) fail(`${archivo}: un .hanzi sin lang="zh": ${m[0]}`);
    }

    // El guqin tocable: 49 botones con su WAV en cada maqueta y cero marcos. El
    // modo estático los deja `disabled`; el vivo no.
    if (chunk === "pagina-guqin.lua" || chunk === "page.lua") {
      const marcos = (fija.match(/<iframe\b/g) || []).length;
      if (marcos !== 0) fail(`${archivo}: ${marcos} <iframe>; el guqin ya no usa marcos para sonar`);
      const golpes = (fija.match(/class="qin-hit/g) || []).length;
      if (golpes !== 98) fail(`${archivo}: ${golpes} zonas tocables, se esperaban 98 (49 × 2 maquetas)`);
      const conNota = (fija.match(/class="qin-hit[^"]*"[^>]*data-nota="audio\/qin-\d+-\d+\.wav"/g) || []).length;
      if (conNota !== 98) fail(`${archivo}: ${conNota} zonas con data-nota, se esperaban 98`);
      const apagados = (fija.match(/class="qin-hit[^"]*"[^>]*\bdisabled\b/g) || []).length;
      if (apagados !== 0 && apagados !== 98) fail(`${archivo}: ${apagados} zonas desactivadas (0 o 98)`);
    }

    // Todo WAV referenciado tiene que existir.
    for (const m of fija.matchAll(/(?:src|href|data-nota)="(?:\/|)?audio\/([^"]+)\.wav"/g)) {
      if (!wavs.includes(m[1] + ".wav")) fail(`${archivo}: referencia audio/${m[1]}.wav y no existe`);
    }

    if (normalizar(fija) !== normalizar(viva)) {
      let k = 0;
      const a = normalizar(fija);
      const b = normalizar(viva);
      while (k < a.length && a[k] === b[k]) k++;
      fail(
        `${archivo}: los dos modos no son la misma página (diferencia en el carácter ${k}): ` +
          `estática ${JSON.stringify(a.slice(k - 30, k + 60))} / viva ${JSON.stringify(b.slice(k - 30, k + 60))}`,
      );
    }
  }
  if (!failures) {
    console.log(`  ✓ ${PAGINAS.length} páginas: un <script>, mapa completo, títulos distintos, mismos bytes sin JS`);
  }

  // ------------------------------------------- la página con JS generado

  const runtime = files["runtime.lua"];
  let bundleBytes = 0;
  let bundleGzip = 0;
  if (!runtime) {
    if (!/<script/i.test(liveHtml)) {
      fail("no hay lua/runtime.lua: la página en vivo sale idéntica a la estática");
    }
  } else {
    const hash = runtime.match(/hash = "([0-9a-f]+)"/)?.[1];
    const entry = runtime.match(/entry = "([^"]+)"/)?.[1];
    if (!hash || !entry) fail("lua/runtime.lua no dice entry y hash");

    const tags = [...liveHtml.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)];
    if (tags.length !== 1) fail(`se esperaba una sola etiqueta <script>, hay ${tags.length}`);
    const only = tags[0]?.[0] ?? "";
    const open = tags[0]?.[0].match(/^<script[^>]*>/)?.[0] ?? "";
    // Un solo archivo y `defer`: sin `type="module"` hay que pedirlo a mano para
    // que el documento esté leído cuando los programas arranquen.
    if (!/^<script src="lua\/page\.js\?v=[0-9a-f]+" defer>$/.test(open)) {
      fail(`la única etiqueta <script> debería ser el bundle con defer: ${open}`);
    }
    if (tags[0] && tags[0][1].trim() !== "") fail("la etiqueta <script> lleva código en línea");
    if (hash && !only.includes(`v=${hash}`)) fail("el hash de la etiqueta no es el del paquete");

    // Nada de JavaScript escrito a mano: ni manejadores en línea, ni `javascript:`.
    const inline = [...liveHtml.matchAll(/\son[a-z]+\s*=\s*"[^"]*"/gi)];
    if (inline.length) fail(`manejadores en línea (JavaScript a mano): ${inline[0][0]}`);
    if (/(?:href|src|action|data)\s*=\s*"javascript:/i.test(liveHtml)) {
      fail("hay una dirección javascript: en un atributo");
    }

    // El paquete es UN archivo: las marcas del bundle corresponden, en orden,
    // a los IDs que anuncia `lua/runtime.lua`; no puede quedar ningún `import`.
    const rutaBundle = path.join(root, "public", entry);
    if (!fs.existsSync(rutaBundle)) {
      fail(`no existe ${entry}`);
    } else {
      const texto = fs.readFileSync(rutaBundle, "utf8");
      const bloque = runtime.match(/modules = \{([\s\S]*?)\n  \}/)?.[1] ?? "";
      const modulos = [...bloque.matchAll(/"([^"]+)"/g)].map((x) => x[1]);
      if (modulos.length < 2) fail("lua/runtime.lua no lista los módulos enlazados en el bundle");
      let manifiesto = "";
      try {
        manifiesto = compactManifest(modulos);
      } catch (err) {
        fail(`${entry}: ${err.message}`);
      }
      if (!manifiesto || texto.split(manifiesto).length !== 2) {
        fail(`${entry}: falta el manifiesto exacto y ordenado de módulos`);
      }
      const cabeceras = modulos.map(header);
      const completas = cabeceras.every((marca) => texto.split(marca).length === 2);
      const sinCompletas = cabeceras.every((marca) => texto.split(marca).length === 1);
      if (!completas && !sinCompletas) fail(`${entry}: faltan o se repiten cabeceras completas de módulos`);
      if (completas) {
        let ultima = -1;
        for (const marca of cabeceras) {
          const posicion = texto.indexOf(marca);
          if (posicion <= ultima) fail(`${entry}: las cabeceras de módulos no siguen el orden anunciado`);
          ultima = posicion;
        }
      }
      if (/(^|\n)[ \t]*(?:import|export)[ \t{]/.test(texto)) {
        fail(`${entry}: quedan sentencias import/export, así que no es un script clásico`);
      }
      try {
        new vm.Script(texto, { filename: entry });
      } catch (err) {
        fail(`${entry}: no compila como script clásico — ${String(err.message).split("\n")[0]}`);
      }
      const peticiones = runtime.match(/requests = (\d+)/)?.[1];
      if (peticiones !== "1") fail(`lua/runtime.lua anuncia ${peticiones} peticiones del paquete, y son 1`);
      bundleBytes = Buffer.byteLength(texto);
      bundleGzip = gzipSync(Buffer.from(texto), { level: 9 }).length;
      const gzipAnunciado = Number(runtime.match(/gzip = (\d+)/)?.[1]);
      if (!gzipAnunciado || gzipAnunciado !== bundleGzip) {
        fail(`lua/runtime.lua anuncia ${gzipAnunciado} bytes con gzip y node:zlib mide ${bundleGzip}`);
      }
      if (bundleGzip > TOPE_GZIP_BYTES) {
        fail(`el bundle gzip mide ${bundleGzip} bytes (tope ${TOPE_GZIP_BYTES})`);
      }
      console.log(`  ✓ bundle: ${modulos.length} módulos en ${entry} (${(bundleBytes / 1024).toFixed(1)} KiB, ${bundleGzip} con gzip de node:zlib)`);
    }

    // Mandos que sólo existen con los programas de Lua en la página.
    const plays = (liveHtml.match(/class="pplay"/g) || []).length;
    if (plays !== 3) fail(`se esperaban 3 mandos de reproducción, hay ${plays}`);
    const states = (liveHtml.match(/class="qin-estado"/g) || []).length;
    if (states !== 2) fail(`se esperaban 2 avisos de teclas, hay ${states}`);
    if (!/\.qin-hit\.sonando/.test(liveHtml)) fail("falta el CSS del barrido");
    if (!/traducidos a JavaScript/.test(liveHtml)) {
      fail("el pie de página no cuenta de dónde sale el JavaScript");
    }
    console.log(`  \u2713 paquete traducido en vivo: 1 <script>, hash ${hash}, 3 mandos`);

    // ------------------------------------------------- presupuesto del paquete
    //
    // Un solo archivo, una sola petición: si el bundle crece sin control, la
    // página tarda más en arrancar y nadie se entera. Los topes son explícitos a
    // propósito — para subirlos hay que pasar por aquí y decir por qué.
    const paquetes = [];
    (function recorrer(dir, dentro) {
      if (!fs.existsSync(dir)) return;
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (e.isDirectory()) recorrer(path.join(dir, e.name), `${dentro}${e.name}/`);
        else if (e.name.endsWith(".js")) paquetes.push(`${dentro}${e.name}`);
      }
    })(pkgDir, "");
    const bytes = paquetes.reduce((t, f) => t + fs.statSync(path.join(pkgDir, f)).size, 0);
    // Topes del bundle: 212000 bytes crudos y 55173 con node:zlib nivel 9
    // (actualmente 211300 y 55089). `SEIS_TONOS_MINIFY=0` es sólo para leer.
    const TOPE_BYTES = 212_000;
    // Tope de archivos: el paquete se sirve entero en UN archivo, que es lo que se
    // ganó al enlazar: antes eran 18 peticiones. Si alguien vuelve a partirlo en
    // módulos ESM, esta es la prueba que lo recuerda.
    const TOPE_ARCHIVOS = 1;
    if (bytes > TOPE_BYTES) {
      fail(`el bundle pesa ${(bytes / 1024).toFixed(1)} KiB (tope ${TOPE_BYTES / 1000} KB): `
        + "si es de verdad, sube TOPE_BYTES en scripts/check-lua.mjs y dilo en el commit");
    }
    if (paquetes.length !== TOPE_ARCHIVOS) {
      fail(`${paquetes.length} archivos JS en public/lua (tope ${TOPE_ARCHIVOS}): cada uno es una petición más `
        + "— el paquete se enlaza en uno solo en scripts/build-client.mjs con scripts/bundle.mjs");
    }
    const anunciado = runtime.match(/bytes = (\d+)/)?.[1];
    if (anunciado && Number(anunciado) !== bundleBytes) {
      fail(`lua/runtime.lua dice ${anunciado} bytes y el bundle tiene ${bundleBytes}: rerun build-client.mjs y build-site.mjs --js`);
    }
    console.log(`  ✓ presupuesto: ${paquetes.length} archivo, ${(bytes / 1024).toFixed(1)} KiB sin comprimir, ${(bundleGzip / 1024).toFixed(1)} KiB con gzip`);

    // ------------------------------------------- ¿la misma página en los dos modos?
    //
    // Apagar el JavaScript no puede cambiar la página: solo los siete sitios que
    // preguntan `client.enabled()`. Esta prueba es la que evita que alguien añada
    // un séptimo sitio dependiente de JS y la versión estática se quede atrás.
  const sinJs = normalizar(staticHtml);
    const conJs = normalizar(liveHtml);
    if (sinJs !== conJs) {
      let i = 0;
      while (i < sinJs.length && sinJs[i] === conJs[i]) i++;
      const recorte = (s) => JSON.stringify(s.slice(Math.max(0, i - 40), i + 80));
      fail(`las dos páginas no son la misma: diferencia en el carácter ${i}\n`
        + `      estática: ${recorte(sinJs)}\n      en vivo:   ${recorte(conJs)}\n`
        + "      o bien es un cambio con sentido (añádelo a SOLO_CON_JS y cuenta aquí), o el modo estático se quedó atrás");
    } else {
      console.log(`  ✓ la versión estática y la viva son la misma página (7 sitios con permiso de diferir)`);
    }
  }
  if (imgs.size !== PAGINAS.length) {
    fail(`las tres páginas comparten ${imgs.size} imagen(es) social(es): cada una necesita la suya`);
  }
}

// ----------------------------------------- lo que se publica junto a la página
//
// El árbol tiene `robots.txt` y un favicon, pero lo que se sirve es `site/`, que
// se genera. Copiarlos es una línea de `build-site.mjs`: si alguien la quita, el
// navegador pide `/favicon.ico` y recibe 404 sin que nada lo diga.
{
  const build = fs.readFileSync(path.join(root, "scripts", "build-site.mjs"), "utf8");
  if (!/robots\.txt/.test(build)) {
    fail("build-site.mjs no copia robots.txt: el sitio publicado pierde la regla");
  }
  if (!/favicon\.svg/.test(build)) {
    fail("build-site.mjs no copia el favicon: el navegador pedirá un icono que no existe");
  }
  if (!/sitemap\.xml/.test(build)) {
    fail("build-site.mjs no genera sitemap.xml: el sitio publicado no lo tiene");
  }
  if (!fs.existsSync(path.join(root, "public", "robots.txt"))) {
    fail("falta public/robots.txt");
  }
  if (!fs.existsSync(path.join(root, "public", "favicon.svg"))) {
    fail("falta public/favicon.svg (lo enlaza cada página)");
  }
  // Las fuentes se sirven desde el sitio: si no están, la página se queda con
  // `system-ui` y nadie se enteraría (el CSS no falla, simplemente no carga).
  for (const f of ["instrument-sans-latin.woff2", "bricolage-grotesque-latin.woff2"]) {
    if (!fs.existsSync(path.join(root, "public", "fonts", f))) {
      fail(`falta public/fonts/${f} (el CSS lo declara con @font-face)`);
    }
  }
}

// ------------------------------------------------------- los trabajos de CI
// Un `name:` de paso con «: » sin comillas no parece YAML roto a simple vista,
// pero lo es: `name: prelude J: los programas, en Node` se lee como un mapa
// anidado y GitHub no llega ni a arrancar el trabajo (falla en 0 s y sin log).
// Pasó en `comprobaciones.yml`. El proyecto no trae analizador YAML —no depende
// de nada—, así que se caza el patrón concreto que mordió.
{
  const dir = path.join(root, ".github", "workflows");
  let revisados = 0;
  if (fs.existsSync(dir)) {
    for (const archivo of fs.readdirSync(dir).filter((a) => /\.ya?ml$/.test(a))) {
      const lineas = fs.readFileSync(path.join(dir, archivo), "utf8").split("\n");
      lineas.forEach((l, i) => {
        const m = l.match(/^\s*-\s+(name|if):\s+(\S.*)$/);
        if (!m) return;
        revisados++;
        const valor = m[2].trim();
        const citado = value => value[0] === '"' || value[0] === "'";
        if (!citado(valor) && /:\s/.test(valor)) {
          fail(`${archivo}:${i + 1}: «${m[1]}» con dos puntos sin comillas, que en YAML abre un mapa: ${valor}`);
        }
      });
    }
  }
  if (revisados) console.log(`  ✓ ${revisados} nombres de paso de CI sin dos puntos libres`);
}

if (failures) {
  console.error(`\n${failures} problem(s) found.`);
  process.exit(1);
}
console.log("\nall Lua checks passed");
