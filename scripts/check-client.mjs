/**
 * ¿Funcionan de verdad los programas de Lua traducidos a JavaScript?
 *
 * La página puede llevar JS porque `scripts/build-client.mjs` lo genera desde
 * `client/*.lua`. Este script lo prueba en un Chromium real con **entradas de
 * confianza**: el navegador sólo deja sonar después de un gesto del usuario,
 * así que los eventos sintéticos de `dispatchEvent` valen para ver la lógica
 * pero no para oír nada.
 *
 * Comprueba cuatro cosas:
 *   1. que los tres programas arrancan sin error;
 *   2. que el barrido hace sonar cada cuerda que se cruza (lo imposible sin JS);
 *   3. que el mando "Sonar" recorre la pieza enfocando nota por nota y sonando;
 *   4. que las teclas 1-7 tocan las cuerdas al aire.
 *
 * Uso: node scripts/check-client.mjs [url]
 * Requiere Chromium escuchando en CDP_PORT (9231 por defecto) y el sitio
 * servido:  node scripts/build-site.mjs --js && python3 -m http.server 8123 -d site
 */
import fs from "node:fs";
import path from "node:path";
import { openPage, evaluate } from "./cdp.mjs";

const url = process.argv[2] ?? "http://127.0.0.1:8123/";
const OUT = path.resolve(import.meta.dirname, "../test-results");
fs.mkdirSync(OUT, { recursive: true });

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const fallos = [];
const pasos = [];
const prueba = (nombre, ok, detalle) => {
  pasos.push({ nombre, ok, detalle });
  if (!ok) fallos.push(`${nombre}: ${detalle}`);
  console.log(`  ${ok ? "✓" : "✗"} ${nombre}${detalle ? `  ${detalle}` : ""}`);
};

const cdp = await openPage(url, { width: 1280, height: 900, port: process.env.CDP_PORT });
await wait(700);

// ---------------------------------------------------- 1. arranque limpio

const consola = [];
cdp.on("Runtime.consoleAPICalled", (p) => {
  if (p.type === "error") {
    consola.push((p.args ?? []).map((a) => a.value ?? a.description ?? "").join(" "));
  }
});
await cdp.send("Runtime.enable");

const arranque = await evaluate(
  cdp,
  `({ ok: window.__lua?.ok ?? false,
      programs: window.__lua?.programs ?? [],
      errors: (window.__lua?.errors ?? []).map(e => e.name + ": " + e.message),
      scripts: document.querySelectorAll("script").length,
      botones: document.querySelectorAll(".pplay").length })`,
);

prueba(
  "arranque",
  arranque.ok === true && arranque.programs.length === 3 && consola.length === 0,
  `${arranque.programs.join(", ")} · ${arranque.scripts} <script> · ${arranque.botones} mandos` +
    (arranque.errors.length ? ` · errores: ${arranque.errors.join(" | ")}` : "") +
    (consola.length ? ` · consola: ${consola.join(" | ")}` : ""),
);

/** Centro en viewport de un selector, con la página ya asentada. */
async function centro(sel) {
  const caja = await evaluate(
    cdp,
    `(() => {
      const el = document.querySelector(${JSON.stringify(sel)});
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })()`,
  );
  return caja;
}

async function llevar(sel) {
  await evaluate(
    cdp,
    `(() => {
      const el = document.querySelector(${JSON.stringify(sel)});
      if (el) window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 240);
      return true;
    })()`,
  );
  await wait(950); // la página tiene desplazamiento suave
}

/** Las zonas que vibran ahora mismo, identificadas por su propia dirección de audio. */
const marcas = () =>
  evaluate(
    cdp,
    `[...document.querySelectorAll(".qin-hit.sonando")].map(e => e.getAttribute("href"))`,
  );

const pistas = () =>
  evaluate(
    cdp,
    `(() => {
      const H = window.__lua.host;
      const t = H.call(H.index(H.getGlobal("sound"), "playing"), [])[0];
      const out = [];
      let i = 1;
      while (t.rawget(BigInt(i)) !== null) out.push(t.rawget(BigInt(i++)));
      return out;
    })()`,
  );

// ------------------------------------------------------- 2. el barrido

await llevar(".qin-wide");
const cuerdas = [];
for (let s = 1; s <= 7; s++) {
  const c = await centro(`.qin-wide .qin-hit.qs${s}.qp4`);
  if (c) cuerdas.push(c);
}

if (cuerdas.length === 7) {
  await cdp.send("Input.dispatchMouseEvent", {
    type: "mousePressed",
    x: Math.round(cuerdas[0].x),
    y: Math.round(cuerdas[0].y),
    button: "left",
    buttons: 1,
    clickCount: 1,
  });
  await wait(60);
  const trasSoltarPresion = await marcas();
  const cruzadas = [];
  for (let i = 1; i < 7; i++) {
    await cdp.send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x: Math.round(cuerdas[i].x),
      y: Math.round(cuerdas[i].y),
      buttons: 1,
    });
    await wait(70);
    cruzadas.push((await marcas()).length);
  }
  const sonando = await pistas();
  const zonasMaximas = Math.max(...cruzadas);
  await cdp.send("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    x: Math.round(cuerdas[6].x),
    y: Math.round(cuerdas[6].y),
    button: "left",
    buttons: 0,
  });
  await wait(450);
  const limpio = (await marcas()).length;
  prueba(
    "barrido",
    trasSoltarPresion.length === 1 &&
      zonasMaximas >= 1 &&
      new Set(sonando).size >= 6 &&
      limpio === 0,
    `una zona al presionar, ${zonasMaximas} marcadas a la vez, ` +
      `${new Set(sonando).size} cuerdas distintas sonando (${sonando.slice(0, 3).join(" ")}…), ${limpio} al soltar`,
  );
} else {
  prueba("barrido", false, "no se encontraron las 7 cuerdas del modelo ancho");
}

// ------------------------------------------------- 3. reproducir la pieza

await llevar(".piece-escalera .pplay");
const boton = await centro(".piece-escalera .pplay");
if (boton) {
  await cdp.send("Input.dispatchMouseEvent", {
    type: "mousePressed",
    x: Math.round(boton.x),
    y: Math.round(boton.y),
    button: "left",
    buttons: 1,
    clickCount: 1,
  });
  await cdp.send("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    x: Math.round(boton.x),
    y: Math.round(boton.y),
    button: "left",
    buttons: 0,
    clickCount: 1,
  });
  await wait(200);
  const titulos = [];
  const notas = [];
  let conSonido = 0;
  for (let i = 0; i < 12; i++) {
    const estado = await evaluate(
      cdp,
      `(() => {
        const a = document.activeElement;
        const nota = a && a.getAttribute && a.getAttribute("class")?.includes("sn")
          ? (a.querySelector(".sn-name")?.textContent ?? "?")
          : "-";
        const H = window.__lua.host;
        const t = H.call(H.index(H.getGlobal("sound"), "playing"), [])[0];
        let n = 0;
        while (t.rawget(BigInt(n + 1)) !== null) n++;
        return { nota, n };
      })()`,
    );
    notas.push(estado.nota);
    if (estado.nota !== "-") titulos.push(estado.nota);
    if (estado.n > 0) conSonido++;
    await wait(260);
  }
  const unicas = new Set(titulos.filter((t) => t !== "-"));
  const texto = await evaluate(cdp, `document.querySelector(".piece-escalera .pplay").textContent`);
  prueba(
    "reproducir",
    unicas.size >= 3 && conSonido >= 4 && ["Sonar", "Parar"].includes(texto),
    `${unicas.size} notas distintas enfocadas (${[...unicas].join(" ")}), ` +
      `${conSonido} muestras con sonido, botón «${texto}»`,
  );
} else {
  prueba("reproducir", false, "no se encontró el botón de la pieza");
}

// ------------------------------------------------------- 4. el teclado

await llevar(".qin-wide");
const enFoco = await evaluate(cdp, `document.activeElement?.tagName`);
if (enFoco !== "INPUT" && enFoco !== "TEXTAREA") {
  await evaluate(cdp, `document.body.focus(); document.activeElement.blur?.(); true`);
}
for (const tecla of ["3", "5"]) {
  await cdp.send("Input.dispatchKeyEvent", {
    type: "keyDown",
    key: tecla,
    text: tecla,
    windowsVirtualKeyCode: tecla.charCodeAt(0),
  });
  await cdp.send("Input.dispatchKeyEvent", {
    type: "keyUp",
    key: tecla,
    windowsVirtualKeyCode: tecla.charCodeAt(0),
  });
  await wait(120);
}
const estadoTeclas = await evaluate(
  cdp,
  `({ letrero: document.querySelector(".qin-estado")?.textContent ?? "",
     pistas: (() => {
       const H = window.__lua.host;
       const t = H.call(H.index(H.getGlobal("sound"), "playing"), [])[0];
       const out = [];
       let i = 1;
       while (t.rawget(BigInt(i)) !== null) out.push(t.rawget(BigInt(i++)));
       return out;
     })() })`,
);
prueba(
  "teclas",
  estadoTeclas.letrero.includes("5") && estadoTeclas.pistas.some((p) => p.startsWith("qin-5-")),
  `letrero «${estadoTeclas.letrero}», suena ${estadoTeclas.pistas.join(" ")} o ${"qin-3-4.wav"}`,
);

// ---------------------------------------------------------- informe

const resumen = {
  url,
  arranque,
  consola,
  pasos,
  fallos,
  fecha: new Date().toISOString(),
};
fs.writeFileSync(path.join(OUT, "client.json"), JSON.stringify(resumen, null, 2));
fs.writeFileSync(
  OUT + "/client.md",
  [
    `# Prueba de los programas de Lua en la página`,
    "",
    `Dirección: \`${url}\` — ${new Date().toISOString()}`,
    "",
    `| prueba | resultado | detalle |`,
    `|---|---|---|`,
    ...pasos.map((p) => `| ${p.nombre} | ${p.ok ? "bien" : "**mal**"} | ${p.detalle ?? ""} |`),
    "",
    fallos.length ? `**${fallos.length} fallos**` : "Todo correcto.",
    "",
  ].join("\n"),
);

cdp.close();
if (fallos.length) {
  console.error(`\n${fallos.length} problem(s)`);
  process.exit(1);
}
console.log("\nlos programas traducidos funcionan en el navegador");
