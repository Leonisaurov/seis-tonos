/**
 * ¿Funcionan de verdad los programas de Lua traducidos a JavaScript?
 *
 * La página puede llevar JS porque `scripts/build-client.mjs` lo genera desde
 * `client/*.lua`. Este script lo prueba en un Chromium real con **entradas de
 * confianza**: el navegador sólo deja sonar después de un gesto del usuario,
 * así que los eventos sintéticos de `dispatchEvent` valen para ver la lógica
 * pero no para oír nada.
 *
 * Comprueba cinco cosas:
 *   1. que los tres programas arrancan sin error;
 *   2. que el barrido hace sonar cada cuerda que se cruza (lo imposible sin JS);
 *   3. que el mando "Sonar" recorre la pieza enfocando nota por nota y sonando;
 *   4. que las teclas 1-7 tocan las cuerdas al aire;
 *   5. que el barrido funciona en la maqueta vertical, con eventos táctiles.
 *
 * Y mide además **cuánto cuesta cada cosa en pasos de Lua** (`H.steps`, la misma
 * cuenta que dispara el `maxSteps` del host). Un programa cuadrático no rompe
 * nada visible: el navegador lo aguanta y sólo se nota en el dedo, así que aquí
 * cada interacción tiene un tope escrito y pasarlo cuenta como fallo.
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
const presupuestos = [];
const prueba = (nombre, ok, detalle, gasto) => {
  pasos.push({ nombre, ok, detalle, gasto });
  if (!ok) fallos.push(`${nombre}: ${detalle}`);
  console.log(
    `  ${ok ? "✓" : "✗"} ${nombre}` + (gasto ? `  ${gasto}` : "") + (detalle ? `  ${detalle}` : ""),
  );
};

/*
 * Topes de pasos de Lua por interacción, deducidos de `scripts/test-dom.mjs`,
 * que corre el mismo código traducido contra un DOM de juguete y da la medida
 * base (cargar `barrido.lua` 22 pasos, cruzar una cuerda 22, una nota de la
 * partitura 16, `parar()` 31). Van 5-6× por encima de esa medida: este script
 * no puede afinar más porque cuenta también los eventos de más que reparte
 * Chromium (un arrastre real no da seis `pointermove`, da los que quiera el
 * compositor) y los programas que se añadan a `client/`. Lo importante es el
 * número impreso: si una interacción pasa de cientos a miles, eso es una
 * regresión de orden, no de centésimas, y el tope está para eso.
 */
// Medido en Chromium con el paquete enlazado (diciembre de 2026), con margen de
// cinco: el tope no discute centésimas, caza el día que alguien meta un bucle
// sobre las 98 zonas táctiles de la página o repase la pieza entera por nota.
// Si una mejora legítima se pasa, se sube aquí y se dice en el commit.
const TOPES = {
  arranque: 550, // medido 103: cargar los tres programas y sus dom.ready
  barrido: 900, // medido 175: pulsar, cruzar siete cuerdas, soltar y quitar las marcas
  reproducir: 800, // medido 159: doce muestras de una pieza de cinco notas
  teclas: 500, // medido 97: dos teclas con su escritura en el letrero y en localStorage
  tactil: 1900, // medido 376: 28 touchmove sobre la maqueta vertical
};

/**
 * Pasos de Lua consumidos desde que arrancó la página. `H.steps` es acumulativo
 * (`beginRun` no lo pone a cero: en la página el host vive lo que vive la
 * pestaña), así que todo se mide de a ratos, restando la lectura anterior.
 *
 * Leer el contador no gasta pasos: es `Number(host.steps)`. Las sondas que ya
 * había (`sound.playing()`) sí cuestan uno por llamada, lo bastante poco para
 * no restarlo.
 */
const pasosLua = () => evaluate(cdp, `Number(window.__lua?.host?.steps ?? 0)`);

/** Apunta la medida, devuelve el texto de la línea y suma un fallo si se pasa. */
function presupuesto(nombre, usado, tope, porQue) {
  presupuestos.push({ nombre, usado, tope, pasada: usado <= tope });
  if (usado > tope) {
    fallos.push(`presupuesto de pasos: «${nombre}» costó ${usado}, el tope es ${tope} — ${porQue}`);
  }
  return `${usado}/${tope} pasos`;
}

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
// Nada más conectar, el contador sólo lleva lo costado al cargar la página.
const pasosArranque = await pasosLua();

prueba(
  "arranque",
  arranque.ok === true && arranque.programs.length === 3 && consola.length === 0,
  `${arranque.programs.join(", ")} · ${arranque.scripts} <script> · ${arranque.botones} mandos` +
    (arranque.errors.length ? ` · errores: ${arranque.errors.join(" | ")}` : "") +
    (consola.length ? ` · consola: ${consola.join(" | ")}` : ""),
  presupuesto(
    "arranque",
    pasosArranque,
    TOPES.arranque,
    "cargar los programas de client/ y sus dom.ready es trabajo fijo, no depende de lo que haya en la página",
  ),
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
  const antesBarrido = await pasosLua();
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
  const gastoBarrido = (await pasosLua()) - antesBarrido;
  prueba(
    "barrido",
    trasSoltarPresion.length === 1 &&
      zonasMaximas >= 1 &&
      new Set(sonando).size >= 6 &&
      limpio === 0,
    `una zona al presionar, ${zonasMaximas} marcadas a la vez, ` +
      `${new Set(sonando).size} cuerdas distintas sonando (${sonando.slice(0, 3).join(" ")}…), ${limpio} al soltar`,
    presupuesto(
      "barrido con ratón",
      gastoBarrido,
      TOPES.barrido,
      "cada cuerda cruzada cuesta lo mismo: pulsar, cruzar, soltar y los quites de la clase",
    ),
  );
} else {
  prueba("barrido", false, "no se encontraron las 7 cuerdas del modelo ancho");
}

// ------------------------------------------------- 3. reproducir la pieza

await llevar(".piece-escalera .pplay");
const boton = await centro(".piece-escalera .pplay");
if (boton) {
  const antesPieza = await pasosLua();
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
  const gastoPieza = (await pasosLua()) - antesPieza;
  prueba(
    "reproducir",
    unicas.size >= 3 && conSonido >= 4 && ["Sonar", "Parar"].includes(texto),
    `${unicas.size} notas distintas enfocadas (${[...unicas].join(" ")}), ` +
      `${conSonido} muestras con sonido, botón «${texto}»`,
    presupuesto(
      "reproducir la pieza",
      gastoPieza,
      TOPES.reproducir,
      "las notas enfocadas durante la muestra, cada una con su foco, su play y su temporizador",
    ),
  );
  // Escapa con la tecla del propio programa: si la pieza siguiera corriendo,
  // los pasos de las teclas y del barrido táctil llevarían los suyos dentro y
  // no se sabría quién gastó qué. (Un tope de `teclas` que se pase justísimo
  // puede significar simplemente que esto ya no para.)
  for (const type of ["keyDown", "keyUp"]) {
    await cdp.send("Input.dispatchKeyEvent", { type, key: "Escape", windowsVirtualKeyCode: 27 });
  }
  await wait(150);
} else {
  prueba("reproducir", false, "no se encontró el botón de la pieza");
}

// ------------------------------------------------------- 4. el teclado

await llevar(".qin-wide");
const enFoco = await evaluate(cdp, `document.activeElement?.tagName`);
if (enFoco !== "INPUT" && enFoco !== "TEXTAREA") {
  await evaluate(cdp, `document.body.focus(); document.activeElement.blur?.(); true`);
}
const antesTeclas = await pasosLua();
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
const gastoTeclas = (await pasosLua()) - antesTeclas;
prueba(
  "teclas",
  estadoTeclas.letrero.includes("5") && estadoTeclas.pistas.some((p) => p.startsWith("qin-5-")),
  `letrero «${estadoTeclas.letrero}», suena ${estadoTeclas.pistas.join(" ")} o ${"qin-3-4.wav"}`,
  presupuesto(
    "dos teclas",
    gastoTeclas,
    TOPES.teclas,
    "cada pulsación lee la tecla, guarda en localStorage, suena y marca la zona",
  ),
);

// ------------------------------------------- 5. el barrido con el dedo (móvil)

// La maqueta vertical es la que se usa de verdad en un teléfono: el arrastre
// táctico no es un ratón simulado, y el navegador puede decidir que lo que
// empieza en una cuerda es un desplazamiento de la página.
await cdp.send("Emulation.setDeviceMetricsOverride", {
  width: 390,
  height: 844,
  deviceScaleFactor: 2,
  mobile: true,
});
await wait(500);
await llevar(".qin-narrow");

const y0 = await evaluate(cdp, `window.scrollY`);
const dedos = [];
for (let s = 1; s <= 7; s++) {
  const c = await centro(`.qin-narrow .qin-hit.qs${s}.qp4`);
  if (c) dedos.push(c);
}

if (dedos.length === 7) {
  const tocado = new Set();
  const marcadas = [];
  const touch = (type, x, y) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: [{ x: Math.round(x), y: Math.round(y) }] });

  // Después del cambio de métricas y del desplazamiento: lo que se mide aquí es
  // el dedo, no el recuadro de la ventana.
  const antesTactil = await pasosLua();
  await touch("touchStart", dedos[0].x, dedos[0].y);
  await wait(90);
  const alPulsar = await marcas();

  for (let i = 1; i < 7; i++) {
    // Pasos cortos: si el dedo salta, el navegador lo lee como un gesto de
    // desplazamiento y mueve la página debajo de las coordenadas.
    const desde = dedos[i - 1];
    const hasta = dedos[i];
    for (let k = 1; k <= 4; k++) {
      const t = k / 4;
      await touch("touchMove", desde.x + (hasta.x - desde.x) * t, desde.y + (hasta.y - desde.y) * t);
    }
    await wait(110);
    const [listas, zonas] = await Promise.all([pistas(), marcas()]);
    for (const p of listas) tocado.add(p);
    marcadas.push(zonas.length);
  }

  await touch("touchEnd", dedos[6].x, dedos[6].y);
  await wait(420);
  const despues = await marcas();
  const y1 = await evaluate(cdp, `window.scrollY`);
  const gastoTactil = (await pasosLua()) - antesTactil;

  prueba(
    "barrido táctil (390 px)",
    alPulsar.length === 1 && tocado.size >= 6 && despues.length === 0 && Math.abs(y1 - y0) < 4,
    `${tocado.size} cuerdas distintas con un dedo (${[...tocado].slice(0, 3).join(" ")}…), ` +
      `hasta ${Math.max(...marcadas)} zonas marcadas, ${despues.length} al soltar, ` +
      `desplazamiento ${Math.round(y1 - y0)} px`,
    presupuesto(
      "barrido con el dedo",
      gastoTactil,
      TOPES.tactil,
      "28 touchMove cortos y sus marcas: Chromium puede repartir más movimientos que los seis del DOM de juguete",
    ),
  );
} else {
  prueba("barrido táctil (390 px)", false, `la maqueta vertical sólo dio ${dedos.length} de 7 cuerdas`);
}

await cdp.send("Emulation.clearDeviceMetricsOverride");

// ---------------------------------------------------------- informe

const resumen = {
  url,
  arranque,
  consola,
  pasos,
  presupuestos,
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
    `Pasos de Lua leídos en \`window.__lua.host.steps\` (acumulativo: cada fila es`,
    `la diferencia entre dos lecturas, una antes del gesto y otra después).`,
    "",
    `| prueba | resultado | detalle | pasos Lua / tope |`,
    `|---|---|---|---|`,
    ...pasos.map((p) => `| ${p.nombre} | ${p.ok ? "bien" : "**mal**"} | ${p.detalle ?? ""} | ${p.gasto ?? "—"} |`),
    "",
    `## Presupuestos de pasos`,
    "",
    ...(presupuestos.length
      ? presupuestos.map(
          (p) =>
            `- \`${p.nombre}\`: ${p.usado} pasos (tope ${p.tope}) ${p.pasada ? "" : "**— pasado**"}`,
        )
      : ["- ninguna interacción llegó a medirse"]),
    "",
    fallos.length ? `**${fallos.length} fallos**` : "Todo correcto.",
    "",
  ].join("\n"),
);

console.log("\npresupuestos de pasos de Lua (medido / tope):");
for (const p of presupuestos) {
  console.log(`  ${p.nombre.padEnd(22)} ${String(p.usado).padStart(6)} / ${p.tope}${p.pasada ? "" : "  PASADO"}`);
}

cdp.close();
if (fallos.length) {
  console.error(`\n${fallos.length} problem(s)`);
  process.exit(1);
}
console.log("\nlos programas traducidos funcionan en el navegador");
