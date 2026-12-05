/**
 * ¿Suena de verdad cada uno de los 49 puntos del guqin, sin JavaScript?
 *
 * Abre la página real, pulsa cada punto con un clic de verdad y comprueba en
 * el marco oculto que el reproductor nativo avanza (paused === false y
 * currentTime > 0). También comprueba que repetir reinicia la nota y que dos
 * cuerdas pueden sonar a la vez.
 *
 * Tiene que ser la variante ESTÁTICA (`node scripts/build-site.mjs`, sin `--js`).
 * Con el paquete cargado el clic de un punto NO navega su marco —es el arreglo
 * del doble sonido: lo toca la pila de `Audio`—, así que aquí no habría
 * reproductor nativo que mirar. Se detecta y se avisa en vez de dar 49 fallos.
 *
 * Uso: node scripts/check-qin.mjs [url]
 * Requiere un Chromium escuchando en CDP_PORT (9231 por defecto).
 */
import fs from "node:fs";
import path from "node:path";

const url = process.argv[2] ?? "http://127.0.0.1:8123/guqin.html";
const PORT = process.env.CDP_PORT ?? "9231";
const OUT = path.resolve(import.meta.dirname, "../test-results");

fs.mkdirSync(OUT, { recursive: true });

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

const c = await attach();
await c.send("Page.enable");
await c.send("Runtime.enable");
await c.send("Network.enable");
await c.send("Network.setCacheDisabled", { cacheDisabled: true });
await c.send("Emulation.setDeviceMetricsOverride", {
  width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false,
});
await c.send("Page.navigate", { url });
await wait(2000);

const evaluate = async (expr) => {
  const r = await c.send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text ?? "evaluate falló");
  return r.result?.value;
};

// Con el Lua traducido cargado, el clic de un punto no navega el marco a
// propósito (lo toca la pila de `Audio`). Esta prueba mide el camino sin
// JavaScript: si hay paquete, se avisa y se sale, en vez de contar 49 "sin audio".
if (await evaluate(`document.querySelectorAll("script").length > 0`)) {
  console.error(
    "esta página lleva el paquete de JavaScript: con él el clic no navega el marco.\n" +
      "  genera la variante estática (node scripts/build-site.mjs) y prueba esa.",
  );
  process.exit(2);
}

const results = [];
const problems = [];

// Estado del reproductor nativo que el navegador crea dentro de cada marco.
const frameState = async (name) =>
  JSON.parse(
    await evaluate(`(() => {
      const f = [...document.querySelectorAll("iframe")].find((x) => x.name === ${JSON.stringify(name)});
      if (!f) return JSON.stringify({ falta: true });
      let d = null;
      try { d = f.contentDocument; } catch (e) { return JSON.stringify({ cruzado: true }); }
      const v = d && (d.querySelector("video") || d.querySelector("audio"));
      if (!v) return JSON.stringify({ sin: true, url: d ? d.location.pathname : "?" });
      return JSON.stringify({
        t: +v.currentTime.toFixed(2), paused: v.paused, dur: +v.duration.toFixed(2),
        src: (v.currentSrc || "").split("/").pop(), err: v.error ? v.error.code : null,
        volumen: v.volume, muteado: v.muted,
      });
    })()`),
  );

const clickHit = async (label) => {
  const box = JSON.parse(
    await evaluate(`(() => {
      const el = [...document.querySelectorAll(".qin-wide .qin-hit")]
        .find((a) => a.getAttribute("aria-label") === ${JSON.stringify(label)});
      if (!el) return JSON.stringify({ falta: true });
      el.scrollIntoView({ block: "center" });
      // La página se desplaza con suavidad: si se pulsa antes de que pare,
      // el punto se mueve bajo el cursor y el clic cae en otro sitio.
      return new Promise((done) => setTimeout(() => {
        const r = el.getBoundingClientRect();
        done(JSON.stringify({ x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height }));
      }, 700));
    })()`),
  );
  if (box.falta) return { falta: true };
  for (const type of ["mousePressed", "mouseReleased"]) {
    await c.send("Input.dispatchMouseEvent", { type, x: box.x, y: box.y, button: "left", clickCount: 1 });
  }
  return box;
};

const names = JSON.parse(
  await evaluate(`JSON.stringify([...document.querySelectorAll(".qin-wide .qin-hit")]
    .map((a) => a.getAttribute("aria-label")))`),
);

console.log(`puntos encontrados en la maqueta ancha: ${names.length}`);

// --- uno por uno, los 49 ---------------------------------------------------
let i = 0;
for (const label of names) {
  i += 1;
  const box = await clickHit(label);
  if (box.falta) {
    problems.push(`no existe la zona táctil: ${label}`);
    continue;
  }
  const target = `qin-${label.match(/Cuerda (\d+)/)[1]}`;
  // El WAV puede tardar en llegar: se espera a que el reproductor nativo
  // exista y avance, en vez de confiar en un tiempo fijo.
  let st = {};
  for (let intento = 0; intento < 12; intento++) {
    await wait(250);
    st = await frameState(target);
    if (!st.falta && !st.cruzado && !st.sin && st.paused === false && st.t > 0) break;
  }
  const ok = !st.falta && !st.cruzado && !st.sin && st.paused === false && st.t > 0 && !st.err;
  results.push({ label, target, ...st, ok, caja: { w: Math.round(box.w), h: Math.round(box.h) } });
  if (!ok) problems.push(`${label} (${target}): ${JSON.stringify(st)}`);
}

const okCount = results.filter((r) => r.ok).length;
console.log(`suenan ${okCount}/${results.length}`);
if (results.length) {
  const first = results[0];
  console.log("ejemplo:", JSON.stringify(first));
}

// --- repetir reinicia la nota ---------------------------------------------
// Espera a que el reproductor de ese marco avance de verdad.
const waitPlaying = async (name, minT = 0.2) => {
  let st = {};
  for (let i = 0; i < 16; i++) {
    await wait(250);
    st = await frameState(name);
    if (!st.falta && !st.cruzado && !st.sin && st.paused === false && st.t > minT) return st;
  }
  return st;
};

const repeat = names[3];
const t1 = `qin-${repeat.match(/Cuerda (\d+)/)[1]}`;
await clickHit(repeat);
const before = await waitPlaying(t1, 0.8);
await clickHit(repeat);
await wait(320);
const after = await frameState(t1);
const restarted = after.t < before.t;
console.log(`repetir ${repeat}: ${before.t}s -> ${after.t}s, reinicia=${restarted}`);
if (!restarted) problems.push(`repetir no reinicia (${before.t} -> ${after.t})`);

// --- dos cuerdas a la vez --------------------------------------------------
const a = names[0];
const b = names[names.length - 1];
const nameA = `qin-${a.match(/Cuerda (\d+)/)[1]}`;
const nameB = `qin-${b.match(/Cuerda (\d+)/)[1]}`;
await clickHit(a);
await waitPlaying(nameA);
await clickHit(b);
const sb = await waitPlaying(nameB);
const sa = await frameState(nameA);
const together = sa.paused === false && sb.paused === false && sa.t > 0 && sb.t > 0;
console.log(`dos a la vez: ${a.match(/Cuerda (\d+)/)[1]} en ${sa.t}s, ${b.match(/Cuerda (\d+)/)[1]} en ${sb.t}s -> ${together}`);
if (!together) problems.push(`no suenan dos a la vez: ${JSON.stringify({ sa, sb })}`);

// --- la maqueta del móvil usa los mismos marcos ---------------------------
await c.send("Emulation.setDeviceMetricsOverride", {
  width: 390, height: 844, deviceScaleFactor: 1, mobile: true,
});
await wait(400);
const narrow = JSON.parse(
  await evaluate(`(() => {
    const w = getComputedStyle(document.querySelector(".qin-wide")).display;
    const n = getComputedStyle(document.querySelector(".qin-narrow")).display;
    const hits = document.querySelectorAll(".qin-narrow .qin-hit").length;
    const r = document.querySelector(".qin-narrow .qin-hit").getBoundingClientRect();
    return JSON.stringify({ wide: w, narrow: n, hits, lado: Math.round(Math.min(r.width, r.height)) });
  })()`),
);
console.log("maqueta estrecha:", JSON.stringify(narrow));
if (narrow.narrow === "none") problems.push("la maqueta vertical no se muestra en el móvil");
if (narrow.hits !== 49) problems.push(`la maqueta vertical tiene ${narrow.hits} puntos`);
if (narrow.lado < 26) problems.push(`punto táctil pequeño en el móvil: ${narrow.lado}px`);

const values = names.map((n) => n);
void values;

fs.writeFileSync(
  path.join(OUT, "qin.json"),
  JSON.stringify({ url, okCount, total: results.length, restarted, together, narrow, problems, results }, null, 2),
);

// Un resumen legible para el chat.
const lines = [
  `# Guqin — ${url}`,
  ``,
  `- Puntos probados: ${results.length}`,
  `- Suenan de verdad: ${okCount}`,
  `- Repetir reinicia: ${restarted ? "sí" : "no"}`,
  `- Dos cuerdas a la vez: ${together ? "sí" : "no"}`,
  `- Maqueta del móvil: ${narrow.hits} puntos, lado ${narrow.lado}px`,
  ``,
  problems.length ? `## Problemas\n\n${problems.map((p) => `- ${p}`).join("\n")}` : `Sin problemas.`,
];
fs.writeFileSync(path.join(OUT, "qin.md"), lines.join("\n"));

console.log(problems.length ? `\n${problems.length} problemas` : "\ntodos los puntos suenan");
for (const p of problems.slice(0, 10)) console.log("  ✗", p);

c.close();
process.exit(problems.length ? 1 : 0);
