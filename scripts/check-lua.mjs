import fs from "node:fs";
import path from "node:path";
import { Interpreter } from "../src/interp.ts";
import { transpile, EmitError } from "../src/emit.ts";
import { fromBytes } from "../src/lexer.ts";

/**
 * Parse every Lua file, translate every client program, render the page in the
 * two modes and assert the basics.
 *
 * Two modes, because the page may or may not ship the JavaScript that
 * `scripts/build-client.mjs` generates from `client/*.lua`:
 *  · static (`SEIS_TONOS_STATIC=1`, how GitHub Pages is published): not a single
 *    `<script>` tag, six tone rows, twelve contours;
 *  · live: exactly one module tag pointing at the generated bundle, no inline
 *    JS, no hand-written `on*=` handlers, and every file the bundle promises
 *    present on disk.
 * Run: node scripts/check-lua.mjs
 */
const root = path.resolve(import.meta.dirname, "..");
const luaDir = path.join(root, "lua");
const clientDir = path.join(root, "client");
const audioDir = path.join(root, "public", "audio");
const pkgDir = path.join(root, "public", "lua");

const files = {};
for (const name of fs.readdirSync(luaDir).filter((f) => f.endsWith(".lua"))) {
  files[name] = fs.readFileSync(path.join(luaDir, name), "utf8");
}

let failures = 0;
const fail = (message) => {
  console.error(`  ✗ ${message}`);
  failures++;
};

const render = (env = {}) => {
  const interp = new Interpreter();
  interp.loader = (name) => files[name] ?? null;
  interp.env = env;
  const page = interp.loadChunk(files["page.lua"])[0];
  return fromBytes(interp.stringify(interp.callValue(interp.index(page, "render"), [])[0]));
};

// -------------------------------------------------- el Lua de la página

for (const [name, src] of Object.entries(files)) {
  try {
    const interp = new Interpreter();
    interp.loader = (file) => files[file] ?? null;
    interp.loadChunk(src);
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
    transpile(fs.readFileSync(path.join(clientDir, name), "utf8"), { chunkName: name });
    console.log(`  ✓ ${name} traduce a JavaScript`);
  } catch (err) {
    const where = err instanceof EmitError && err.line ? ` (línea ${err.line})` : "";
    fail(`${name}: ${err.message}${where}`);
  }
}

// ------------------------------------------------------------ las dos páginas

if (!failures) {
  const wavs = fs.existsSync(audioDir)
    ? fs.readdirSync(audioDir).filter((f) => f.endsWith(".wav"))
    : [];

  const staticHtml = render({ SEIS_TONOS_STATIC: "1" });
  const liveHtml = render();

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
    const srcs = [...html.matchAll(/(?:src|href)="(?:\/|)?audio\/([^"]+)\.wav"/g)].map(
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
    const hits = [...html.matchAll(/class="qin-hit[^"]*"[^>]*href="audio\/qin-(\d+)-(\d+)\.wav"/g)];
    if (hits.length !== 98) fail(`${label}: se esperaban 98 zonas táctiles, hay ${hits.length}`);
    const pairs = new Set(hits.map((m) => `${m[1]}-${m[2]}`));
    if (pairs.size !== 49) fail(`${label}: se esperaban 49 notas distintas, hay ${pairs.size}`);
    for (let s = 1; s <= 7; s++) {
      for (let p = 1; p <= 7; p++) {
        if (!pairs.has(`${s}-${p}`)) fail(`${label}: falta la cuerda ${s} punto ${p}`);
      }
    }
    const frames = (html.match(/<iframe name="qin-\d+-\d+"/g) || []).length;
    if (frames !== 49) fail(`${label}: se esperaban 49 marcos de audio, hay ${frames}`);
    if (!/href="audio\/qin-1-1\.wav" target="qin-1-1"/.test(html)) {
      fail(`${label}: cada punto debe apuntar a su propio marco`);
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

  // ------------------------------------------- la página con JS generado

  const runtime = files["runtime.lua"];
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
    if (!/^<script type="module" src="lua\/page\.js\?v=[0-9a-f]+">$/.test(open)) {
      fail(`la única etiqueta <script> debería apuntar al paquete generado: ${open}`);
    }
    if (tags[0] && tags[0][1].trim() !== "") fail("la etiqueta <script> lleva código en línea");
    if (hash && !only.includes(`v=${hash}`)) fail("el hash de la etiqueta no es el del paquete");

    // Nada de JavaScript escrito a mano: ni manejadores en línea, ni `javascript:`.
    const inline = [...liveHtml.matchAll(/\son[a-z]+\s*=\s*"[^"]*"/gi)];
    if (inline.length) fail(`manejadores en línea (JavaScript a mano): ${inline[0][0]}`);
    if (/(?:href|src|action|data)\s*=\s*"javascript:/i.test(liveHtml)) {
      fail("hay una dirección javascript: en un atributo");
    }

    // Todo lo que el paquete anuncia tiene que estar en el disco.
    for (const m of runtime.matchAll(/"((?:rt|app)\/[a-z0-9_-]+\.js)"/g)) {
      if (!fs.existsSync(path.join(pkgDir, m[1]))) fail(`el paquete anuncia ${m[1]} y no existe`);
    }
    if (!fs.existsSync(path.join(root, "public", entry))) fail(`no existe ${entry}`);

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
    // Son 18 archivos que el navegador pide uno detrás de otro: si el paquete
    // crece sin control, la página tarda más en arrancar y nadie se entera.
    const paquetes = [];
    (function recorrer(dir, dentro) {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (e.isDirectory()) recorrer(path.join(dir, e.name), `${dentro}${e.name}/`);
        else if (e.name.endsWith(".js")) paquetes.push(`${dentro}${e.name}`);
      }
    })(pkgDir, "");
    const bytes = paquetes.reduce((t, f) => t + fs.statSync(path.join(pkgDir, f)).size, 0);
    const TOPE_BYTES = 260_000;
    const TOPE_ARCHIVOS = 24;
    if (bytes > TOPE_BYTES) {
      fail(`el paquete traducido pesa ${(bytes / 1024).toFixed(1)} KiB (tope ${TOPE_BYTES / 1000} KB): `
        + "si es de verdad, sube TOPE_BYTES en check-lua.mjs y dilo en el commit");
    }
    if (paquetes.length > TOPE_ARCHIVOS) {
      fail(`${paquetes.length} archivos JS (tope ${TOPE_ARCHIVOS}): cada uno es una petición más`);
    }
    console.log(`  ✓ presupuesto: ${paquetes.length} archivos, ${(bytes / 1024).toFixed(1)} KiB sin comprimir`);

    // ------------------------------------------- ¿la misma página en los dos modos?
    //
    // Apagar el JavaScript no puede cambiar la página: solo los cinco sitios que
    // preguntan `client.enabled()`. Esta prueba es la que evita que alguien añada
    // un sexto sitio dependiente de JS y la versión estática se quede atrás.
    const SOLO_CON_JS = [
      [/<script[^>]*><\/script>/g, ""], // client.head()
      [/\/\* -{6,} lo que s[oó]lo existe con los programas[\s\S]*?(?=<\/style>)/g, ""], // client.css()
      [/\s<button type="button" class="pplay"[^>]*>Sonar<\/button>/g, ""], // partitura
      [/<p class="qin-tip">[\s\S]*?<\/p>/g, ""], // aviso de teclas
      [/<p><strong>Seis tonos del canton.s.<\/strong>[^<]*<\/p>/, "PIE"], // client.summary()
    ];
    const normalizar = (html) => {
      let s = html;
      for (const [re, destino] of SOLO_CON_JS) s = s.replace(re, destino);
      // El hueco que deja client.css() al no escribir nada no es una diferencia
      // de página: se colapsan los espacios antes de comparar.
      return s.replace(/\s+/g, " ");
    };
    const sinJs = normalizar(staticHtml);
    const conJs = normalizar(liveHtml);
    if (sinJs !== conJs) {
      let i = 0;
      while (i < sinJs.length && sinJs[i] === conJs[i]) i++;
      const recorte = (s) => JSON.stringify(s.slice(Math.max(0, i - 40), i + 80));
      fail(`las dos páginas no son la misma: diferencia en el carácter ${i}\n`
        + `      estática: ${recorte(sinJs)}\n      en vivo:   ${recorte(conJs)}\n`
        + "      o bien es un cambio con sentido (añádelo a SOLO_CON_JS), o el modo estático se quedó atrás");
    } else {
      console.log(`  ✓ la versión estática y la viva son la misma página (5 sitios con permiso de diferir)`);
    }
  }
}

if (failures) {
  console.error(`\n${failures} problem(s) found.`);
  process.exit(1);
}
console.log("\nall Lua checks passed");
