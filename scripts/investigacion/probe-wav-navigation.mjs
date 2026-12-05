/**
 * ¿Suena un iframe que navega directo a un .wav, sin JavaScript?
 *
 * Si sí, el guqin se puede tocar de verdad sin una línea de JS: cada cuerda es
 * un enlace cuya navegación abre el WAV en su propio iframe.
 *
 * Uso: node scripts/investigacion/probe-wav-navigation.mjs
 */
import fs from "node:fs";
import path from "node:path";

const PORT = process.env.CDP_PORT ?? "9231";
const OUT = "/tmp/wav-probe";
const WAV = path.resolve(import.meta.dirname, "../../public/audio/qin-3-4.wav");

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
for (const n of [1, 2, 3]) fs.copyFileSync(WAV, path.join(OUT, `nota${n}.wav`));

const html = `<!doctype html>
<meta charset="utf-8">
<style>
  body { font: 16px system-ui; background: #14161a; color: #eee; padding: 20px; }
  .cuerda { position: relative; height: 56px; margin: 8px 0; background: #223; }
  .cuerda a { position: absolute; inset: 0; display: block; }
  .cuerda span { position: absolute; left: 8px; top: 18px; }
  iframe { position: absolute; left: 0; top: 0; width: 100%; height: 100%;
           opacity: .001; border: 0; pointer-events: none; }
</style>
<body>
  <p>tres cuerdas, cada una con su iframe oculto</p>

  <div class="cuerda" id="c1">
    <span>cuerda 1</span>
    <a href="nota1.wav" target="m1" id="a1" aria-label="cuerda 1"></a>
    <iframe name="m1"></iframe>
  </div>
  <div class="cuerda" id="c2">
    <span>cuerda 2</span>
    <a href="nota2.wav" target="m2" id="a2" aria-label="cuerda 2"></a>
    <iframe name="m2"></iframe>
  </div>
  <div class="cuerda" id="c3">
    <span>cuerda 3</span>
    <a href="nota3.wav" target="m3" id="a3" aria-label="cuerda 3"></a>
    <iframe name="m3"></iframe>
  </div>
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
await new Promise((r) => server.listen(8913, "127.0.0.1", r));

async function attach() {
  const res = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: "PUT" });
  const target = await res.json();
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
  return {
    send: (method, params = {}) =>
      new Promise((r) => {
        const n = ++id;
        pending.set(n, r);
        ws.send(JSON.stringify({ id: n, method, params }));
      }),
    close: () => ws.close(),
  };
}

const c = await attach();
await c.send("Page.enable");
await c.send("Runtime.enable");
await c.send("Page.navigate", { url: "http://127.0.0.1:8913/index.html" });
await new Promise((r) => setTimeout(r, 1200));

const evalx = async (expr) => {
  const r = await c.send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
  return r.result?.value;
};

const clickAt = async (x, y) => {
  for (const type of ["mousePressed", "mouseReleased"]) {
    await c.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
  }
};

const clickCuerda = async (id) => {
  const box = JSON.parse(
    await evalx(`(() => { const r = document.getElementById(${JSON.stringify(id)}).getBoundingClientRect();
      return JSON.stringify({ x: r.x + r.width / 2, y: r.y + r.height / 2 }); })()`),
  );
  await clickAt(box.x, box.y);
  await new Promise((r) => setTimeout(r, 1000));
};

/** Estado del audio dentro de cada iframe. */
const estado = async () =>
  JSON.parse(
    await evalx(`(async () => {
      const out = [];
      for (const f of document.querySelectorAll("iframe")) {
        let d = null;
        try {
          const doc = f.contentDocument;
          const a = doc && doc.querySelector("audio");
          d = a ? { t: +a.currentTime.toFixed(2), paused: a.paused, src: (a.currentSrc||"").split("/").pop() }
                : { sinAudio: true, url: doc ? doc.location.pathname : "?" };
        } catch (e) { d = { error: String(e) }; }
        out.push({ marco: f.name, ...d });
      }
      return JSON.stringify(out);
    })()`),
  );

console.log("inicial:", JSON.stringify(await estado()));

await clickCuerda("c1");
console.log("tras tocar la 1:", JSON.stringify(await estado()));

await clickCuerda("c2");
await clickCuerda("c3");
console.log("tras tocar 2 y 3:", JSON.stringify(await estado()));

// ¿Repite si se vuelve a tocar la misma cuerda?
const antes = await estado();
await clickCuerda("c1");
const despues = await estado();
console.log("repetir la 1:", JSON.stringify(despues));
console.log("¿reinició?:", JSON.stringify({ antes: antes[0], despues: despues[0] }));

fs.writeFileSync("/tmp/wav-probe/result.json", JSON.stringify({ despues }, null, 2));
c.close();
server.close();
process.exit(0);
