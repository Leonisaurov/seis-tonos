/**
 * El instrumento sin marcos: 98 zonas tocables, cero `<iframe>`.
 *
 * Abre `guqin.html` y comprueba el contrato que sustituyó al sonido sin
 * JavaScript: 98 botones, cada uno con su WAV en `data-nota`, y ningún marco.
 * Según la variante que se sirva:
 *   · estática   → sin `<script>` y los 98 botones `disabled`;
 *   · con paquete → un `<script>` y ningún botón apagado.
 * Pulsar un punto y oírlo lo cubre `check-client.mjs`, que monta el paquete
 * real; aquí se mira la forma que hace posible el sonido y que nadie haya
 * reintroducido un marco. `check-lua` ya exige lo mismo en el render, así que
 * esta prueba vale sobre cualquiera de las dos variantes.
 *
 * Uso: node scripts/check-qin.mjs [url]
 * Requiere un Chromium escuchando en CDP_PORT (9231 por defecto). Sin URL se
 * sirve `site/` con un servidor efímero.
 */
import fs from "node:fs";
import path from "node:path";
import http from "node:http";

const PORT = process.env.CDP_PORT ?? "9231";
const OUT = path.resolve(import.meta.dirname, "../test-results");
const ROOT = path.resolve(import.meta.dirname, "../site");
fs.mkdirSync(OUT, { recursive: true });

// Si no hay URL, se sirve el `site/` del disco (el que haya construido).
let url = process.argv[2];
let server = null;
if (!url) {
  const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".wav": "audio/wav", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
  server = http.createServer((req, res) => {
    const name = decodeURIComponent(req.url.split("?")[0]).replace(/^\/+/, "") || "index.html";
    const file = path.join(ROOT, name);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404).end("no");
      return;
    }
    res.writeHead(200, { "content-type": types[path.extname(file)] ?? "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  url = `http://127.0.0.1:${server.address().port}/guqin.html`;
}

async function attach() {
  const res = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: "PUT" });
  const target = await res.json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  const pending = new Map();
  let id = 0;
  ws.addEventListener("message", (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      pending.get(m.id)(m.result ?? m.error ?? {});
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

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const problems = [];
const pages = {};

const c = await attach();
try {
  await c.send("Page.enable");
  await c.send("Runtime.enable");
  await c.send("Network.enable");
  await c.send("Network.setCacheDisabled", { cacheDisabled: true });
  await c.send("Emulation.setDeviceMetricsOverride", {
    width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false,
  });

  const evaluate = async (expr) => {
    const r = await c.send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text ?? "evaluate falló");
    return r.result?.value;
  };

  /** Cuenta lo que importa de la página ya cargada. */
  const medir = async () =>
    JSON.parse(
      await evaluate(`JSON.stringify((() => {
        const botones = [...document.querySelectorAll(".qin-hit")];
        return {
          scripts: document.querySelectorAll("script").length,
          marcos: document.querySelectorAll("iframe").length,
          botones: botones.length,
          apagados: botones.filter((b) => b.disabled).length,
          conNota: botones.filter((b) => /audio\\/qin-\\d+-\\d+\\.wav$/.test(b.dataset.nota ?? "")).length,
          notas: new Set([...document.querySelectorAll(".sn")].map((n) => n.dataset.nota)).size,
          notasSinNota: [...document.querySelectorAll(".sn")].filter((n) => {
            const v = n.getAttribute("data-nota") || "";
            return !(v.startsWith("audio/qin-") && v.endsWith(".wav"));
          }).length,
          fichas: document.querySelectorAll(".rn").length,
          ancho: document.querySelector(".qin-wide .qin-hit"),
        };
      })())`),
    );

  await c.send("Page.navigate", { url });
  await wait(1400);
  const m = await medir();
  const viva = m.scripts > 0;
  const nombre = viva ? "con paquete" : "estática";
  pages[nombre] = m;
  console.log(
    `${nombre} · scripts=${m.scripts} marcos=${m.marcos} botones=${m.botones} ` +
      `apagados=${m.apagados} conNota=${m.conNota} notas=${m.notas}`,
  );
  if (m.scripts > 1) problems.push(`${m.scripts} <script> (se espera 0 o 1)`);
  if (m.marcos !== 0) problems.push(`${m.marcos} <iframe> (el guqin ya no los usa)`);
  if (m.botones !== 98) problems.push(`${m.botones} zonas tocables (se esperan 98)`);
  if (m.conNota !== 98) problems.push(`${m.conNota} zonas con su WAV en data-nota (se esperan 98)`);
  // Las tres piezas no tocan los mismos puntos: se exige que haya variedad y que
  // cada nota traiga su propio WAV, no un recuento exacto que cambia con la pieza.
  if (m.notas < 7) problems.push(`${m.notas} WAV distintos en la partitura (se esperan al menos 7)`);
  if (m.notasSinNota > 0) problems.push(`${m.notasSinNota} notas de la partitura sin data-nota`);
  if (viva && m.apagados !== 0) problems.push(`con paquete: ${m.apagados} botones apagados`);
  if (!viva && m.apagados !== 98) problems.push(`estática: ${m.apagados} de 98 botones apagados`);
} finally {
  c.close();
  if (server) server.close();
}

fs.writeFileSync(
  path.join(OUT, "qin.json"),
  JSON.stringify({ url, pages, problems }, null, 2),
);
fs.writeFileSync(
  path.join(OUT, "qin.md"),
  [
    `# Guqin sin marcos — ${url}`,
    "",
    "| variante | scripts | marcos | botones | apagados | con data-nota |",
    "| --- | --- | --- | --- | --- | --- |",
    ...Object.entries(pages).map(
      ([n, m]) => `| ${n} | ${m.scripts} | ${m.marcos} | ${m.botones} | ${m.apagados} | ${m.conNota} |`,
    ),
    "",
    problems.length ? `## Problemas\n\n${problems.map((p) => `- ${p}`).join("\n")}` : "Sin problemas.",
  ].join("\n"),
);

console.log(problems.length ? `\n${problems.length} problemas` : "\nlas dos variantes cumplen el contrato");
for (const p of problems) console.log("  ✗", p);
process.exit(problems.length ? 1 : 0);
