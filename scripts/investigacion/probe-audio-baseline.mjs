/**
 * Control: ¿este Chromium reproduce audio y avanza currentTime?
 * Compara un play() por JS tras un clic real con un autoplay inicial.
 *
 * Uso: node scripts/investigacion/probe-audio-baseline.mjs
 */
import fs from "node:fs";
import path from "node:path";

const PORT = process.env.CDP_PORT ?? "9231";
const OUT = "/tmp/native-probe";
const WAV = path.resolve(import.meta.dirname, "../../public/audio/qin-3-4.wav");

fs.mkdirSync(OUT, { recursive: true });
fs.copyFileSync(WAV, path.join(OUT, "nota.wav"));

const html = `<!doctype html><meta charset="utf-8">
<body style="font:18px system-ui;padding:24px">
<button id="b" style="padding:20px 30px;font-size:18px">play por JS</button>
<audio id="a" src="nota.wav" preload="auto"></audio>
<script>
  window.log = [];
  const a = document.getElementById("a");
  document.getElementById("b").addEventListener("click", async () => {
    try { await a.play(); log.push("play ok"); }
    catch (e) { log.push("play falló: " + e.name); }
  });
</script>
</body>`;
fs.writeFileSync(path.join(OUT, "e-baseline.html"), html);

const server = (await import("node:http")).createServer((req, res) => {
  const name = decodeURIComponent(req.url.split("?")[0]).replace(/^\//, "") || "e-baseline.html";
  const file = path.join(OUT, name);
  if (!fs.existsSync(file)) return void res.writeHead(404).end("no");
  res.writeHead(200, {
    "content-type": name.endsWith(".wav") ? "audio/wav" : "text/html; charset=utf-8",
    "cache-control": "no-store",
  });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(8912, "127.0.0.1", r));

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
await c.send("Page.navigate", { url: "http://127.0.0.1:8912/e-baseline.html" });
await new Promise((r) => setTimeout(r, 1500));

const evalx = async (expr) => {
  const r = await c.send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
  return r.result?.value;
};

console.log("antes del clic:", await evalx(`JSON.stringify({paused:a.paused, rs:a.readyState, dur:a.duration, muted:a.muted})`));

const box = JSON.parse(await evalx(`(() => { const r = b.getBoundingClientRect();
  return JSON.stringify({x:r.x+r.width/2, y:r.y+r.height/2}); })()`));
for (const type of ["mousePressed", "mouseReleased"]) {
  await c.send("Input.dispatchMouseEvent", { type, x: box.x, y: box.y, button: "left", clickCount: 1 });
}
await new Promise((r) => setTimeout(r, 1500));

console.log("después:", await evalx(`JSON.stringify({paused:a.paused, t:+a.currentTime.toFixed(2), log:window.log})`));

console.log("autoplay sin clic:", await evalx(`(async () => {
  const x = new Audio("nota.wav");
  try { await x.play(); return "ok t=" + x.currentTime.toFixed(2); }
  catch (e) { return "bloqueado: " + e.name; }
})()`));

c.close();
server.close();
process.exit(0);
