/**
 * Capturas de la página con CDP, contra un Chromium que ya está corriendo.
 * Uso: node scripts/investigacion/shoot.mjs [url]
 */
import fs from "node:fs";
import { openPage, screenshot, evaluate } from "../cdp.mjs";

const url = process.argv[2] ?? "http://127.0.0.1:8123/cantones.html";
const out = "artifacts";
fs.mkdirSync(out, { recursive: true });

const desk = await openPage(url, { width: 1280, height: 1000, scale: 2 });
const info = await evaluate(desk, `JSON.stringify({
  audios: document.querySelectorAll("audio").length,
  holds: document.querySelectorAll(".hold").length,
  guqin: document.querySelectorAll(".guqin-row").length,
  words: document.querySelectorAll(".word").length,
  height: document.documentElement.scrollHeight,
  overflow: document.documentElement.scrollWidth > window.innerWidth
})`);
console.log("escritorio:", info);

await screenshot(desk, `${out}/escritorio.png`);
await screenshot(desk, `${out}/escucha.png`, { selector: "#escucha" });
await screenshot(desk, `${out}/escucha-pieza.png`, { selector: ".piece" });
await screenshot(desk, `${out}/escucha-holds.png`, { selector: ".holds" });
await screenshot(desk, `${out}/escucha-guqin.png`, { selector: ".guqin" });
await screenshot(desk, `${out}/tonos.png`, { selector: "#tonos" });
await screenshot(desk, `${out}/palabras.png`, { selector: "#palabras" });
await desk.close();

const phone = await openPage(url, { width: 390, height: 844, scale: 2, mobile: true });
const phoneInfo = await evaluate(phone, `JSON.stringify({
  overflow: document.documentElement.scrollWidth > window.innerWidth,
  width: document.documentElement.scrollWidth
})`);
console.log("móvil:", phoneInfo);
await screenshot(phone, `${out}/movil-escucha.png`, { selector: "#escucha" });
await phone.close();

// Comprueba que los WAV cargan de verdad, con sus cabeceras.
const check = await openPage(url, { width: 900, height: 700, scale: 1 });
const audioCheck = await eval_audio(check);
console.log("audio:", audioCheck);
await check.close();

async function eval_audio(cdp) {
  return evaluate(
    cdp,
    `(async () => {
      const names = ["pieza","hold-1","hold-3","guqin-1","guqin-6","word-1","word-6","tone-1","tone-6"];
      const out = [];
      for (const n of names) {
        const r = await fetch("audio/" + n + ".wav");
        const b = await r.arrayBuffer();
        const h = new DataView(b);
        const riff = String.fromCharCode(h.getUint8(0),h.getUint8(1),h.getUint8(2),h.getUint8(3));
        out.push({ n, status: r.status, bytes: b.byteLength, riff,
                   hz: h.getUint32(24, true), bits: h.getUint16(34, true) });
      }
      return JSON.stringify(out);
    })()`,
  );
}

console.log("capturas listas");
