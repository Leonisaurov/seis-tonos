import fs from "node:fs";
import path from "node:path";
import { Interpreter } from "../src/interp.ts";

/**
 * Render every tone's WAV once and write it into public/audio.
 * The Worker then serves static files instead of synthesising on each request.
 * Run: node scripts/build-audio.mjs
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
interp.loader = (name) => files[name] ?? null;
const audio = interp.loadChunk(files["audio.lua"])[0];
const data = interp.loadChunk(files["data.lua"])[0];

const tones = data.tones;
let written = 0;

for (const tone of tones) {
  const bytes = interp.call(audio.wav, [tone])[0];
  const name = `tone-${tone.tone}.wav`;
  fs.writeFileSync(path.join(outDir, name), Buffer.from(bytes, "binary"));
  console.log(`  ${name}  ${bytes.length} bytes`);
  written++;
}

console.log(`wrote ${written} files to public/audio`);
