import fs from "node:fs";
import path from "node:path";
import { Interpreter } from "../src/interpServer.ts";

/**
 * Genera de una vez todo el audio de la página y lo deja en public/audio.
 * El sitio se sirve estático: los WAV son archivos, nunca se sintetizan al
 * pedir la página (eso tardaba 5 s y cortaba la petición).
 *
 * Uso: node scripts/build-audio.mjs            (regenera todo, ~5 min)
 *      node scripts/build-audio.mjs --si-faltan (solo si falta algún WAV)
 *
 * `--si-faltan` es el modo de `npm run build`: comprobar los 67 nombres es
 * instantáneo y evita regenerar ocho segundos de audio por cada commit.
 */
const root = path.resolve(import.meta.dirname, "..");
const luaDir = path.join(root, "lua");
const outDir = path.join(root, "public", "audio");

fs.mkdirSync(outDir, { recursive: true });

const files = {};
for (const name of fs.readdirSync(luaDir).filter((f) => f.endsWith(".lua"))) {
  files[name] = fs.readFileSync(path.join(luaDir, name), "utf8");
}

const interp = new Interpreter();
interp.maxSteps = 500_000_000;
interp.loader = (name) => files[name] ?? null;

const audio = interp.loadChunk(files["audio.lua"])[0];
const data = interp.loadChunk(files["data.lua"])[0];
const tones = interp.index(data, "tones");

const call = (fn, args) => interp.callValue(fn, args)[0];
const method = (table, name) => interp.index(table, name);

const jobs = [];
// Cinco alturas (`hold`), no seis: solo hay cinco niveles de referencia.
const HOLD_LEVELS = 5;
for (let i = 1n; i <= 6n; i++) {
  const tone = interp.index(tones, i);
  jobs.push([`tone-${i}.wav`, method(audio, "wav"), tone]);
  jobs.push([`word-${i}.wav`, method(audio, "word"), tone]);
  if (i <= BigInt(HOLD_LEVELS)) {
    jobs.push([`hold-${i}.wav`, method(audio, "sustain"), interp.index(tone, "start")]);
  }
}
// El guqin: siete cuerdas por siete puntos de pulsación, que es lo único que
// suena en la página. Los viejos `guqin-N.wav` de la lista ya no se usan.
const STRINGS = 7;
const SPOTS = 7;
for (let c = 1n; c <= BigInt(STRINGS); c++) {
  for (let p = 1n; p <= BigInt(SPOTS); p++) {
    jobs.push([`qin-${c}-${p}.wav`, method(audio, "string"), c, p]);
  }
}

jobs.push(["pieza.wav", method(audio, "piece"), tones]);

// Con `--si-faltan` basta con que estén todos los nombres: si faltan, se
// regenera el juego entero (el sintetizador es determinista, así que el
// resultado es el mismo archivo).
if (process.argv.includes("--si-faltan")) {
  const faltan = jobs.filter(([name]) => !fs.existsSync(path.join(outDir, name)));
  if (faltan.length === 0) {
    console.log(`  audio ya completo: ${jobs.length} WAV, no se regenera`);
    process.exit(0);
  }
  console.log(`  faltan ${faltan.length} WAV: se regenera el audio entero`);
}

// Borra los WAV anteriores para no dejar restos de versiones viejas.
for (const f of fs.readdirSync(outDir)) {
  if (f.endsWith(".wav")) fs.unlinkSync(path.join(outDir, f));
}

let total = 0;
for (const [name, fn, ...args] of jobs) {
  const t0 = Date.now();
  const bytes = call(fn, args);
  fs.writeFileSync(path.join(outDir, name), Buffer.from(bytes, "binary"));
  total += bytes.length;
  console.log(`  ${name.padEnd(13)} ${String(bytes.length).padStart(7)} bytes  ${Date.now() - t0} ms`);
}

console.log(`\n${jobs.length} archivos, ${(total / 1024).toFixed(0)} KiB en public/audio`);
