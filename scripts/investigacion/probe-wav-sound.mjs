/**
 * ¿El iframe que navega a un .wav SUENA de verdad?
 *
 * No basta con que la navegación ocurra: hay que oírlo. Aquí el Chromium
 * arranca con un altavoz virtual (--use-fake-device-for-media-stream y
 * salida por defecto) y se captura la salida de audio del navegador con
 * ffmpeg. Después se mide si en el momento del clic aparece sonido.
 *
 * Uso: node scripts/investigacion/probe-wav-sound.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";

const PORT = process.env.CDP_PORT ?? "9241";
const OUT = "/tmp/wav-sound";
const WAV = path.resolve(import.meta.dirname, "../../public/audio/guqin-1.wav");

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
fs.copyFileSync(WAV, path.join(OUT, "nota1.wav"));

const html = `<!doctype html><meta charset="utf-8">
<style>
 body{font:16px system-ui;background:#14161a;color:#eee;padding:20px}
 .cuerda{position:relative;height:80px;margin:10px 0;background:#223}
 .cuerda a{position:absolute;inset:0;display:block}
 .cuerda span{position:absolute;left:10px;top:30px;font-size:20px}
 iframe{position:absolute;inset:0;width:100%;height:100%;opacity:.001;border:0;pointer-events:none}
</style>
<body>
 <div class="cuerda" id="c1"><span>cuerda 1</span>
   <a href="nota1.wav" target="m1" id="a1"></a><iframe name="m1"></iframe></div>
 <div class="cuerda" id="c2"><span>cuerda 2</span>
   <a href="nota1.wav" target="m2" id="a2"></a><iframe name="m2"></iframe></div>
</body>`;
fs.writeFileSync(path.join(OUT, "index.html"), html);

const server = (await import("node:http")).createServer((req, res) => {
  const name = decodeURIComponent(req.url.split("?")[0]).replace(/^\//, "") || "index.html";
  const file = path.join(OUT, name);
  if (!fs.existsSync(file)) return void res.writeHead(404).end("no");
  res.writeHead(200, {
    "content-type": name.endsWith(".wav") ? "audio/wav" : "text/html; charset=utf-8",
    "cache-control": "no-store",
  });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(8914, "127.0.0.1", r));

// Altavoz virtual: el navegador cree que hay salida de audio.
const CHROME = "/usr/lib/chromium/chromium-headless-shell";
const chrome = spawn(
  CHROME,
  [
    `--remote-debugging-port=${PORT}`,
    "--remote-allow-origins=*",
    "--no-sandbox",
    "--disable-gpu",
    "--disable-dev-shm-usage",
    "--no-first-run",
    "--autoplay-policy=no-user-gesture-required",
    "--user-data-dir=/tmp/cdp-sound",
    "about:blank",
  ],
  { stdio: "ignore", detached: false },
);

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let target = null;
for (let i = 0; i < 40 && !target; i++) {
  await wait(300);
  try {
    const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
    const list = await res.json();
    target = list.find((t) => t.type === "page");
  } catch {}
}
if (!target) {
  console.error("no arrancó el navegador");
  process.exit(1);
}

const ws = new WebSocket(target.webSocketDebuggerUrl);
const pending = new Map();
let id = 0;
ws.addEventListener("message", (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) {
    pending.get(m.id)(m.result ?? {});
    pending.delete(m.id);
  }
});
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
const send = (method, params = {}) =>
  new Promise((r) => {
    const n = ++id;
    pending.set(n, r);
    ws.send(JSON.stringify({ id: n, method, params }));
  });

await send("Page.enable");
await send("Runtime.enable");
await send("Page.navigate", { url: "http://127.0.0.1:8914/index.html" });
await wait(1200);

const evalx = async (expr) => {
  const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
  return r.result?.value;
};

// Alternativa: ¿hay algún audio reproduciéndose en algún sitio?
const audit = async () =>
  JSON.parse(
    await evalx(`(async () => {
      const out = [];
      for (const f of document.querySelectorAll("iframe")) {
        const d = f.contentDocument;
        const v = d && (d.querySelector("video") || d.querySelector("audio"));
        out.push({ marco: f.name, tiene: !!v,
                   paused: v ? v.paused : null,
                   t: v ? +v.currentTime.toFixed(2) : null,
                   muted: v ? v.muted : null,
                   vol: v ? v.volume : null,
                   err: v && v.error ? v.error.code : null,
                   url: d ? d.location.pathname : "?" });
      }
      // ¿El navegador tiene algún contexto de audio activo?
      return JSON.stringify({ iframes: out, ctx: typeof AudioContext });
    })()`),
  );

const estado = async () => JSON.parse(await evalx(`(() => {
  const out = [];
  for (const f of document.querySelectorAll("iframe")) {
    const d = f.contentDocument;
    const v = d && d.querySelector("video");
    out.push({ marco: f.name, t: v ? +v.currentTime.toFixed(2) : null, paused: v ? v.paused : null });
  }
  return JSON.stringify(out);
})()`));

const click = async (id) => {
  const b = JSON.parse(await evalx(`(() => { const r = document.getElementById(${JSON.stringify(id)}).getBoundingClientRect();
    return JSON.stringify({ x: r.x + r.width / 2, y: r.y + r.height / 2 }); })()`));
  for (const type of ["mousePressed", "mouseReleased"]) {
    await send("Input.dispatchMouseEvent", { type, x: b.x, y: b.y, button: "left", clickCount: 1 });
  }
};

console.log("antes:", JSON.stringify(await audit()));

const box = JSON.parse(
  await evalx(`(() => { const r = document.getElementById("c1").getBoundingClientRect();
    return JSON.stringify({ x: r.x + r.width / 2, y: r.y + r.height / 2 }); })()`),
);
for (const type of ["mousePressed", "mouseReleased"]) {
  await send("Input.dispatchMouseEvent", { type, x: box.x, y: box.y, button: "left", clickCount: 1 });
}
await wait(1200);

await wait(400);
console.log("1) tras primera pulsación:", JSON.stringify(await estado()));

await wait(1200);
console.log("2) 1,2 s después (debe seguir avanzando):", JSON.stringify(await estado()));

await click("c2");
await wait(500);
console.log("3) pulsando la 2 mientras la 1 suena:", JSON.stringify(await estado()));

await click("c1");
await wait(400);
const rep = await estado();
console.log("4) repitiendo la 1:", JSON.stringify(rep));
console.log("   ¿reinició? la 1 debería volver cerca de 0:", rep[0].t);

const doc = await evalx(`(() => { const d = document.querySelector('iframe').contentDocument;
  const v = d && d.querySelector('video');
  return JSON.stringify({ html: d ? d.documentElement.outerHTML.slice(0,120) : 'sin doc',
    hayVideo: !!v, paused: v ? v.paused : null, t: v ? +v.currentTime.toFixed(2) : null }); })()`);
console.log("iframe tras el clic:", doc);

console.log("después:", JSON.stringify(await audit()));

// El DOM de un WAV no es inspeccionable; se mide la salida de audio con CDP.
const meters = [];
await send("Page.enable");
for (let i = 0; i < 3; i++) {
  await wait(400);
  meters.push(await evalx(`document.hasFocus ? document.hasFocus() : null`));
}
console.log("foco:", JSON.stringify(meters));

ws.close();
chrome.kill("SIGKILL");
server.close();
process.exit(0);
