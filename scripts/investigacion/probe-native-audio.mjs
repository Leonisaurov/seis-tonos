/**
 * ¿Se puede disparar audio con un clic sin JavaScript?
 *
 * Monta varias páginas con mecanismos nativos distintos y mide por CDP si el
 * audio avanza de verdad después de un clic real.
 *
 * Uso: node scripts/investigacion/probe-native-audio.mjs
 * Requiere un Chromium en el puerto 9231.
 */
import fs from "node:fs";
import path from "node:path";

const PORT = process.env.CDP_PORT ?? "9231";
const OUT = "/tmp/native-probe";
const WAV = path.resolve(import.meta.dirname, "../../public/audio/qin-3-4.wav");

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
fs.copyFileSync(WAV, path.join(OUT, "nota.wav"));

const page = (name, body, css = "") => `<!doctype html>
<meta charset="utf-8"><title>${name}</title>
<style>
  body { font: 18px system-ui; background: #14161a; color: #eee; padding: 24px; }
  a { display: inline-block; padding: 14px 22px; background: #2b6; color: #04120a;
      border-radius: 8px; text-decoration: none; margin: 8px 0; font-weight: 700; }
  ${css}
</style>
${body}
`;

// 1. El enlace envuelve al propio <audio>: el clic cae dentro del reproductor.
fs.writeFileSync(
  path.join(OUT, "a-audio-enlace.html"),
  page(
    "audio dentro del enlace",
    `<a href="#" id="p" data-probe><audio src="nota.wav"></audio></a>
     <p>El enlace contiene el reproductor.</p>`,
  ),
);

// 2. El clic cambia el :target; un <audio autoplay> se muestra con CSS.
fs.writeFileSync(
  path.join(OUT, "b-target.html"),
  page(
    "target",
    `<div id="p" data-probe><a href="#go">tocar</a></div>
     <div id="go"><audio src="nota.wav" autoplay></audio></div>`,
    `#go { display: none; } #go:target { display: block; }
     div#p > a { display: inline-block; padding: 14px 22px; background: #2b6; color: #04120a; border-radius: 8px; font-weight: 700; }`,
  ),
);

// 3. Un iframe sin src que carga la nota: el clic navega el iframe.
fs.writeFileSync(
  path.join(OUT, "c-iframe.html"),
  page(
    "iframe",
    `<a href="nota.html" target="marco" id="p" data-probe>tocar</a>
     <iframe name="marco" width="320" height="50"></iframe>`,
  ),
);
fs.writeFileSync(path.join(OUT, "nota.html"), `<audio autoplay controls src="nota.wav"></audio>`);

// 4. Varias notas seguidas: cada iframe ocupa su propio hueco.
fs.writeFileSync(
  path.join(OUT, "d-varias.html"),
  page(
    "varias",
    `<div style="display:flex;gap:10px">
       <a href="nota.html" target="m1" id="p" data-probe>1</a>
       <a href="nota.html" target="m2">2</a>
       <a href="nota.html" target="m3">3</a>
     </div>
     <iframe name="m1" width="120" height="40"></iframe>
     <iframe name="m2" width="120" height="40"></iframe>
     <iframe name="m3" width="120" height="40"></iframe>`,
    `a { width: 64px; text-align: center; }`,
  ),
);

// ----------------------------- servidor mínimo ---------------------------
const server = (await import("node:http")).createServer((req, res) => {
  const name = decodeURIComponent(req.url.split("?")[0]).replace(/^\//, "") || "a-audio-enlace.html";
  const file = path.join(OUT, name);
  if (!fs.existsSync(file)) {
    res.writeHead(404).end("no");
    return;
  }
  res.writeHead(200, {
    "content-type": name.endsWith(".wav") ? "audio/wav" : "text/html; charset=utf-8",
    "cache-control": "no-store",
  });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(8911, "127.0.0.1", r));

// ----------------------------- CDP ---------------------------------------
async function attach() {
  const res = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: "PUT" });
  const target = await res.json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  const pending = new Map();
  let id = 0;
  ws.addEventListener("message", (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      pending.get(m.id)(m.result ?? { error: m.error });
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

const evaluate = async (c, expr) => {
  const r = await c.send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
  return r.result?.value;
};

const cases = [
  ["a-audio-enlace.html", "audio dentro de <a>"],
  ["b-target.html", ":target + autoplay"],
  ["c-iframe.html", "iframe con autoplay"],
  ["d-varias.html", "tres enlaces, tres iframes"],
];

const report = [];

for (const [file, label] of cases) {
  const c = await attach();
  await c.send("Page.enable");
  await c.send("Runtime.enable");
  await c.send("Network.enable");
  await c.send("Network.setCacheDisabled", { cacheDisabled: true });
  await c.send("Page.navigate", { url: `http://127.0.0.1:8911/${file}` });
  await new Promise((r) => setTimeout(r, 1200));

  const box = JSON.parse(
    await evaluate(
      c,
      `(() => { const e = document.getElementById("p"); const r = e.getBoundingClientRect();
        return JSON.stringify({ x: r.x + r.width / 2, y: r.y + r.height / 2 }); })()`,
    ),
  );

  for (const type of ["mousePressed", "mouseReleased"]) {
    await c.send("Input.dispatchMouseEvent", { type, x: box.x, y: box.y, button: "left", clickCount: 1 });
  }
  await new Promise((r) => setTimeout(r, 1200));

  // Lee cada audio de la página principal y de sus iframes.
  const tree = JSON.parse(
    await evaluate(
      c,
      `(async () => {
        const dig = (doc) => {
          const out = [];
          for (const a of doc.querySelectorAll("audio")) {
            out.push({ src: (a.currentSrc || a.src || "").split("/").pop(), paused: a.paused,
                       t: +a.currentTime.toFixed(2), err: a.error ? a.error.code : null });
          }
          for (const f of doc.querySelectorAll("iframe")) {
            try { out.push(...dig(f.contentDocument)); } catch (e) { out.push({ bloqueado: true }); }
          }
          return out;
        };
        return JSON.stringify(dig(document));
      })()`,
    ),
  );

  report.push({ caso: label, audios: tree });
  await c.close();
  console.log(`\n${label}`);
  for (const a of tree) console.log("   ", JSON.stringify(a));
}

const started = report.filter((r) => r.audios.some((a) => a.t > 0)).map((r) => r.caso);
console.log(`\nSuenan de verdad: ${started.length}/${report.length}`);
console.log(started.join(" · "));
fs.writeFileSync("/tmp/native-probe/result.json", JSON.stringify(report, null, 2));

server.close();
process.exit(0);
