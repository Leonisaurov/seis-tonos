import fs from "node:fs";
import path from "node:path";
import { Interpreter } from "../src/interp.ts";
import { fromBytes } from "../src/lexer.ts";

/**
 * Parse every Lua file, then render the page and assert the basics:
 * no script tags, six tone rows, six chart contours.
 * Run: node scripts/check-lua.mjs
 */
const root = path.resolve(import.meta.dirname, "..");
const luaDir = path.join(root, "lua");
const files = {};
for (const name of fs.readdirSync(luaDir).filter((f) => f.endsWith(".lua"))) {
  files[name] = fs.readFileSync(path.join(luaDir, name), "utf8");
}

let failures = 0;
const fail = (message) => {
  console.error(`  ✗ ${message}`);
  failures++;
};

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

if (!failures) {
  try {
    const interp = new Interpreter();
    interp.loader = (name) => files[name] ?? null;
    const page = interp.loadChunk(files["page.lua"])[0];
    const html = fromBytes(interp.stringify(interp.callValue(interp.index(page, "render"), [])[0]));

    if (/<script/i.test(html)) fail("the document contains a script tag");
    const rows = (html.match(/class="tone"/g) || []).length;
    if (rows !== 6) fail(`expected 6 tone rows, found ${rows}`);
    const contours = (html.match(/class="trace/g) || []).length;
    if (contours !== 12) fail(`expected 12 contours (desktop + phone), found ${contours}`);
    if (/-(?![\d.])/.test("") ) fail("unused");

    const bad = [...html.matchAll(/(?:d|cy|y1|y2)="([^"]*\s-\d{3,})"/g)];
    if (bad.length) fail(`suspicious off-canvas coordinate: ${bad[0][1]}`);

    // --- audio -------------------------------------------------------
    const audioDir = path.join(root, "public", "audio");
    const wavs = fs.existsSync(audioDir)
      ? fs.readdirSync(audioDir).filter((f) => f.endsWith(".wav"))
      : [];
    const srcs = [...html.matchAll(/src="(?:\/|)?audio\/([^"]+)\.wav"/g)].map((m) => `${m[1]}.wav`);
    const missing = [...new Set(srcs)].filter((f) => !wavs.includes(f));
    if (missing.length) fail(`audio referenciado y ausente: ${missing.join(", ")}`);
    if (new Set(srcs).size !== 24) fail(`se esperaban 24 pistas distintas, hay ${new Set(srcs).size}`);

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

    if (!failures) console.log(`  ✓ page renders (${html.length} bytes, ${rows} tones, ${contours} contours, no scripts)`);
  } catch (err) {
    fail(`page render: ${err.message}`);
  }
}

if (failures) {
  console.error(`\n${failures} problem(s) found.`);
  process.exit(1);
}
console.log("\nall Lua checks passed");
