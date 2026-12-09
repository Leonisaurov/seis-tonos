/**
 * ¿Funcionan de verdad los programas de Lua traducidos a JavaScript?
 *
 * La página puede llevar JS porque `scripts/build-client.mjs` lo genera desde
 * `client/*.lua`. Este script lo prueba en un Chromium real con **entradas de
 * confianza**: el navegador sólo deja sonar después de un gesto del usuario,
 * así que los eventos sintéticos de `dispatchEvent` valen para ver la lógica
 * pero no para oír nada.
 *
 * Comprueba seis cosas:
 *   1. que los tres programas arrancan sin error;
 *   2. que el barrido hace sonar cada cuerda que se cruza (lo imposible sin JS);
 *   3. que el mando "Sonar" recorre la pieza enfocando nota por nota y sonando;
 *   4. que las teclas 1-7 tocan las cuerdas al aire;
 *   5. que el barrido funciona en la maqueta vertical, con eventos táctiles.
 *   6. que `load`/`loadfile`/`dofile`/`require` y `task.await` funcionan en navegador.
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
import { cases } from "./lua-cases.mjs";

// El guqin tocable vive ahora en `guqin.html` y la portada no tiene instrumento:
// las pruebas de interacción van a la página del cantonés, que conserva el suyo.
const url = process.argv[2] ?? "http://127.0.0.1:8123/cantones.html";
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
  cargaDinamica: 1300, // medido 276: carga VFS, regresiones Lua dinámicas y cancelación tardía
  barrido: 900, // medido 175: pulsar, cruzar siete cuerdas, soltar y quitar las marcas
  reproducir: 800, // medido 159: doce muestras de una pieza de cinco notas
  teclas: 500, // medido 97: dos teclas con su escritura en el letrero y en localStorage
  tactil: 1900, // medido 376: 28 touchmove sobre la maqueta vertical
  // medido 116: 17 de las llamadas a `store` y ~99 del arranque que trae la
  // recarga (van dentro a propósito: persistir es caro justamente porque hay que
  // volver a cargar). Ver el comentario del bloque 6 sobre el contador.
  store: 500,
  storeBloqueado: 400, // medido 50: una tecla con localStorage lanzando SecurityError
  // El juego va a 62 fotogramas por segundo (`timer.frame`), no a los 17 de un
  // `timer.every(60)`: el mismo tiempo de espera cuesta 3,6× más pasos, y eso es
  // justo lo que se quería (las notas se mueven, no saltan).
  juego: 4500, // medido 2138: empezar, caer hasta la primera nota (~1,5 s) y una tecla
  olvido: 3000, // medido 1469: 1,4 s de pista viva, ~17 pasos por fotograma
  juegoMovil: 4500, // medido 2264: empezar y tocar la calle con el dedo, sin teclado
  // Cambiar a concierto rehace la lista de notas y elegir pieza: trabajo de una
  // vez, más la caída entera hasta la primera nota a 62 fotogramas.
  concierto: 4500, // medido ~2400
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
  arranque.ok === true &&
    // Los cuatro programas de `client/`: si aparece uno nuevo, hay que nombrarlo aquí
    // (igual que las cabeceras del paquete en check-lua), para que el arranque no se
    // conforme con «cargó algo» y compruebe que cargó lo que se escribió.
    ["barrido", "partitura", "ritmo", "teclas"].every((n) => arranque.programs.includes(n)) &&
    consola.length === 0,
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

const regresionesCargaDinamica = [
  ["goto con local y closure por reentrada", "1\t2\n"],
  ["goto cierra local al salir de su ámbito", "cierra\t1\n2\ncierra\t2\n"],
  ["goto cierra primero el bloque interior", "interior\nexterior\ninterior\n2\nexterior\n"],
  ["goto conserva yield de cierre", "true\tcierra\ntrue\tcierra\ntrue\t2\n"],
  ["closure conserva local sombreada", "1\t2\n"],
].map(([name, expected]) => {
  const test = cases.find((candidate) => candidate.name === name);
  if (!test) throw new Error(`falta el caso diferencial «${name}»`);
  return { name, source: test.source, expected };
});

const antesCargaDinamica = await pasosLua();
const cargaDinamica = await evaluate(
  cdp,
  `(() => {
    const H = window.__lua.host;
    const regresiones = ${JSON.stringify(regresionesCargaDinamica)};
    const [loaded] = H.loadChunk('local env={base=40}; assert(assert(load("return base + 2", "=browser", "t", env))() == 42); local file=assert(io.open("dynamic.lua", "w")); file:write("return 42"); file:close(); assert(assert(loadfile("dynamic.lua"))() == 42); local envfile=assert(io.open("env.lua", "w")); envfile:write("return base+2"); envfile:close(); assert(assert(loadfile("env.lua", "t", env))() == 42); assert(dofile("dynamic.lua") == 42); local module=assert(io.open("module.lua", "w")); module:write("return {value=42}"); module:close(); assert(require("module").value == 42); return "ok"', "=browser-load");
    if (loaded !== "ok") return Promise.resolve("load/loadfile/dofile/require falló");
    for (const test of regresiones) {
      const inicio = H.out.length;
      const wrapper = "local run = assert(load(" + JSON.stringify(test.source) + ", " + JSON.stringify("=" + test.name) + ', "t")); return run()';
      H.loadChunk(wrapper, "=browser-load-regression");
      const actual = H.out.slice(inicio).join("");
      if (actual !== test.expected) return Promise.resolve(test.name + ": salida " + JSON.stringify(actual) + ", esperada " + JSON.stringify(test.expected));
    }
    let fulfillCancelled;
    let fulfillCancelledClose;
    H.globals.rawset("cancelFuture", H.createFuture(new Promise(resolve => { fulfillCancelled = resolve; })));
    H.globals.rawset("dynamicCloseFuture", H.createFuture(new Promise(resolve => { fulfillCancelledClose = resolve; })));
    H.globals.rawset("dynamicCancelledClosed", 0n);
    H.globals.rawset("dynamicCancelledResumed", false);
    const [cancelCallback] = H.loadChunk('local source = "return function() local resource <close> = setmetatable({}, {__close=function() task.await(dynamicCloseFuture); dynamicCancelledClosed=dynamicCancelledClosed+1 end}); task.await(cancelFuture); dynamicCancelledResumed=true end"; return assert(load(source, "=browser-cancel-dynamic", "t"))()', "=browser-cancel-loader");
    const cancelledHandle = H.dispatchCallback(cancelCallback, []);
    if (!cancelledHandle || H.taskStatus(cancelledHandle)[0] !== "waiting") return Promise.resolve("callback dinámico cancelable no esperó el Future");
    if (!H.cancelTask(cancelledHandle) || H.taskStatus(cancelledHandle)[0] !== "waiting" || H.globals.rawget("dynamicCancelledClosed") !== 0n) return Promise.resolve("cancelar el callback dinámico no esperó el cierre");
    const [syncCallback] = H.loadChunk('return function() return "task.await" end', "=browser-sync");
    if (syncCallback.taskable || H.dispatchCallback(syncCallback, []) !== null) return Promise.resolve("callback síncrono se clasificó como tarea");
    const [shadowCallback] = H.loadChunk("return function() local task={await=function() return 42 end}; return task.await() end", "=browser-shadow");
    if (shadowCallback.taskable || H.dispatchCallback(shadowCallback, []) !== null) return Promise.resolve("task local se clasificó como tarea");
    let fulfill;
    const future = H.createFuture(new Promise(resolve => { fulfill = resolve; }));
    H.globals.rawset("future", future);
    const [callback] = H.loadChunk("return function() return task.await(future) end", "=browser-await");
    const task = H.dispatchCallback(callback, []);
    const [aliasCallback] = H.loadChunk("local esperar = task.await; return function() return esperar(future) end", "=browser-await-alias");
    const aliasTask = H.dispatchCallback(aliasCallback, []);
    const [helperCallback] = H.loadChunk("local function esperar() return task.await(future) end; return function() return esperar() end", "=browser-await-helper");
    const helperTask = H.dispatchCallback(helperCallback, []);
    const [localAliasCallback] = H.loadChunk("return function() local esperar = task.await; return esperar(future) end", "=browser-local-await-alias");
    const localAliasTask = H.dispatchCallback(localAliasCallback, []);
    const tasks = [task, aliasTask, helperTask, localAliasTask];
    if (tasks.some(handle => !handle)) return Promise.resolve("callback o alias no taskable");
    return new Promise(resolve => {
      const start = performance.now();
      const check = () => {
        const states = tasks.map(handle => H.taskStatus(handle)[0]);
        if (states.every(status => status === "completed")) {
          const cancelled = H.taskStatus(cancelledHandle)[0] === "cancelled" && H.globals.rawget("dynamicCancelledClosed") === 1n && H.globals.rawget("dynamicCancelledResumed") === false;
          resolve(cancelled && tasks.every(handle => H.taskResult(handle)[0] === 42n) ? "ok" : "cancelación tardía reanudó el callback o resultado incorrecto");
        } else if (states.includes("failed")) resolve("falló una tarea dinámica");
        else if (performance.now() - start > 1500) resolve("timeout: " + states.join(","));
        else setTimeout(check, 0);
      };
      fulfillCancelledClose([42n]);
      fulfillCancelled([42n]);
      fulfill([42n]);
      check();
    });
  })()`,
);
const gastoCargaDinamica = (await pasosLua()) - antesCargaDinamica;
prueba(
  "load dinámico: closures, goto, <close> y task.await en el navegador",
  cargaDinamica === "ok",
  `callback dinámico: ${cargaDinamica}`,
  presupuesto(
    "carga dinámica",
    gastoCargaDinamica,
    TOPES.cargaDinamica,
    "interpretar regresiones Lua 5.4, reanudar y cancelar callbacks task.await",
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
    `[...document.querySelectorAll(".qin-hit.sonando")].map(e => e.dataset.nota)`,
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

// ---------------------------------------- 6. `store` en un navegador de verdad
//
// Doce casos de `test-dom.mjs` cubren el puente con un `localStorage` de juguete,
// pero ese DOM **nunca se recarga** y nunca lanza un `SecurityError` de verdad. Lo
// que se comprueba aquí es lo que no se puede ver ahí: que el punto elegido
// sobreviva a una recarga real y a una sesión nueva, que el puente de bytes
// devuelva idéntica una clave y un valor con UTF-8 (las cadenas Lua son bytes), y
// que un navegador que bloquea `localStorage` no tumbe la página: los cuatro
// métodos no lanzan nunca, `get` da nil y el teclado sigue sonando.
//
// Ojo con la contabilidad: `H.steps` es el contador **de un host**, y una recarga
// trae un host nuevo que empieza de cero. Un presupuesto que cruce la recarga no
// puede ser `después - antes` (daría negativo: lo dio, -850, y el tope lo cazó); se
// suman los dos tramos y el segundo lleva dentro el arranque de la página.

const CLAVE = "seis-tonos.prueba ✓ 漢";
const VALOR = "la3 ✓ 漢 🎼 9223372036854775807";
// Una cadena Lua es bytes: en el host eso es un JS string con un carácter por
// byte UTF-8. Si el puente convirtiera mal, `vuelta` daría otro string o el
// navegador guardaría otra cosa.
const aBytes = (s) =>
  Array.from(new TextEncoder().encode(s), (b) => String.fromCharCode(b)).join("");
const cB = aBytes(CLAVE);
const vB = aBytes(VALOR);

const lua = (cuerpo) =>
  evaluate(cdp, `(() => { const H = window.__lua.host; const st = H.getGlobal("store");
    const get = (k) => H.call(H.index(st, "get"), [k])[0];
    const set = (k, v) => H.call(H.index(st, "set"), [k, v]);
    ${cuerpo} })()`);
const recargar = async () => {
  await cdp.send("Page.reload", { ignoreCache: false });
  await wait(1400);
  await evaluate(cdp, `document.fonts.ready.then(() => true)`).catch(() => {});
  await wait(300);
};
const letrero = () => evaluate(cdp, `document.querySelector(".qin-estado")?.textContent ?? ""`);
const pulsar = async (k) => {
  for (const type of ["keyDown", "keyUp"]) {
    await cdp.send("Input.dispatchKeyEvent", {
      type,
      key: k,
      text: k,
      windowsVirtualKeyCode: k.charCodeAt(0),
    });
  }
  await wait(220);
};

await llevar(".qin-wide");
const antesStore = await pasosLua();
const puntoAntes = await letrero();
const primera = await lua(`
  set(${JSON.stringify(cB)}, ${JSON.stringify(vB)});
  return JSON.stringify({
    vuelta: get(${JSON.stringify(cB)}) === ${JSON.stringify(vB)},
    // Lo que guarda el navegador, visto con sus propias claves: si el puente no
    // convirtiera, la clave UTF-8 no existiría y existiría la de bytes.
    bruto: localStorage.getItem(${JSON.stringify(CLAVE)}),
    brutoComoBytes: localStorage.getItem(${JSON.stringify(cB)}),
    ausente: get("no.existe.en.este.navegador") ?? null,
    numero: get("qin.punto") ?? null,
  });
`);
const rPrimera = JSON.parse(primera);
const antesDelViaje = JSON.parse(
  await lua(`
    return JSON.stringify({ punto: get("qin.punto") ?? null, vuelta: get(${JSON.stringify(cB)}) === ${JSON.stringify(vB)} });`),
);
const pasosPreRecarga = await pasosLua();
await recargar();
const despuesDelViaje = JSON.parse(
  await lua(`
    return JSON.stringify({
      vuelta: get(${JSON.stringify(cB)}) === ${JSON.stringify(vB)},
      punto: get("qin.punto") ?? null,
      cuerda: get("qin.cuerda") ?? null,
    });`),
);
const despuesBorrar = await lua(`
  H.call(H.index(st, "remove"), [${JSON.stringify(cB)}]);
  H.call(H.index(st, "clear"), []);
  return JSON.stringify({
    clave: get(${JSON.stringify(cB)}) ?? null,
    punto: get("qin.punto") ?? null,
    bruto: localStorage.getItem(${JSON.stringify(CLAVE)}),
    llaves: Object.keys(localStorage).length,
  });
`);
const gastoStore = (pasosPreRecarga - antesStore) + (await pasosLua());
const rBorrar = JSON.parse(despuesBorrar);
prueba(
  "store en navegador real",
  rPrimera.vuelta &&
    rPrimera.bruto === VALOR &&
    rPrimera.brutoComoBytes === null &&
    rPrimera.ausente === null &&
    antesDelViaje.vuelta &&
    despuesDelViaje.vuelta &&
    despuesDelViaje.punto === antesDelViaje.punto &&
    rBorrar.clave === null &&
    rBorrar.punto === null &&
    rBorrar.llaves === 0,
  `bytes: la clave vuelve idéntica y el navegador la guarda como UTF-8 de verdad ` +
    `(leerla con los bytes crudos da ${JSON.stringify(rPrimera.brutoComoBytes)}); ` +
    `clave ausente → nil ✓; recarga: el punto ${antesDelViaje.punto} sigue siendo ` +
    `${despuesDelViaje.punto} y el valor con ✓/漢/🎼 sobrevive; remove+clear dejan ` +
    `${rBorrar.llaves} claves`,
  presupuesto(
    "store (escribir, recargar, borrar)",
    gastoStore,
    TOPES.store,
    "dos escrituras, cuatro lecturas, un remove, un clear — y el arranque de la página tras la recarga, que va dentro",
  ),
);

// Y el navegador que lo bloquea: el getter de `localStorage` lanza al tocarlo.
const bloque = await cdp.send("Page.addScriptToEvaluateOnNewDocument", {
  source:
    "Object.defineProperty(window, 'localStorage', { configurable: true, " +
    "get() { throw new DOMException('blocked by the browser', 'SecurityError'); } });",
});
await recargar();
const antesBloqueo = await pasosLua();
const letreroAlAbrir = await letrero();
await llevar(".qin-wide");
await pulsar("4");
const letreroTrasTecla = await letrero();
const conBloqueo = JSON.parse(
  await lua(`
    let lanzo = null;
    try { H.call(H.index(st, "set"), ["x", "1"]); } catch (e) { lanzo = String(e); }
    let lanzoGet = null;
    try { lanzoGet = get("x") ?? null; } catch (e) { lanzoGet = String(e); }
    return JSON.stringify({
      errores: (window.__lua?.errors ?? []).length,
      ok: window.__lua?.ok ?? null,
      lanzo, lanzoGet,
    });`),
);
const gastoBloqueo = (await pasosLua()) - antesBloqueo;
await cdp.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: bloque.identifier });
prueba(
  "store con localStorage bloqueado",
  conBloqueo.lanzo === null &&
    conBloqueo.lanzoGet === null &&
    conBloqueo.errores === 0 &&
    letreroTrasTecla !== letreroAlAbrir,
  `el bloqueador hacía que tocar ` +
    `«${CLAVE.slice(0, 12)}…» y leerla no lanzara: set=${conBloqueo.lanzo} get=${conBloqueo.lanzoGet}; ` +
    `la página arrancó (ok=${conBloqueo.ok}, ` +
    `${conBloqueo.errores} errores) y la tecla 4 cambió el letrero ` +
    `«${letreroAlAbrir}» → «${letreroTrasTecla}»`,
  presupuesto(
    "una tecla con localStorage bloqueado",
    gastoBloqueo,
    TOPES.storeBloqueado,
    "el programa de teclas intenta guardar, falla en silencio, pinta y suena",
  ),
);
await recargar();

// ------------------------------------------- 7. la portada, que no tiene guqin

/*
 * `index.html` es la única página sin instrumento, y es la que más se olvida:
 * `check-client` arrancaba en el cantonés y navegaba al guqin. Aquí se comprueba
 * lo que se rompía en silencio: que el teclado no se come el espacio
 * (`client/teclas.lua` tiene que salirse sin un `.qin`), que no hay tablero ni
 * mandos, y que la página arranca sin errores.
 */
await cdp.send("Page.navigate", { url: url.replace("cantones.html", "index.html") });
await wait(1200);
const portada = JSON.parse(
  await evaluate(
    cdp,
    `(() => {
      const tiene = (sel) => document.querySelector(sel) !== null;
      const espacio = new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true });
      document.body.dispatchEvent(espacio);
      return JSON.stringify({
        guqin: tiene(".qin"), tablero: tiene(".rcaja"), mandos: document.querySelectorAll(".pplay").length,
        espacioCancelado: espacio.defaultPrevented,
        ok: window.__lua?.ok ?? false,
        errores: (window.__lua?.errors ?? []).length,
        audio: document.querySelectorAll("audio").length,
      });
    })()`,
  ),
);
prueba(
  "la portada no tiene programas de guqin",
  portada.ok === true &&
    portada.errores === 0 &&
    portada.guqin === false &&
    portada.tablero === false &&
    portada.mandos === 0 &&
    portada.espacioCancelado === false,
  `guqin=${portada.guqin} · tablero=${portada.tablero} · mandos=${portada.mandos} · ` +
    `espacio cancelado=${portada.espacioCancelado} · ${portada.audio} reproductores · ` +
    `errores=${portada.errores}`,
);

// ------------------------------------------------- 8. el juego de las notas

/*
 * El tablero cae con `requestAnimationFrame`? No: con `timer.every(60)`, que en la
 * página traducida es el mismo reloj del DOM. Aquí se prueba lo que el usuario ve:
 * pulsar la tecla en el instante en que la nota cruza la línea suma, y el marcador
 * se pinta solo cuando una nota se pasa sin que nadie la toque.
 *
 * Va al final porque cambia de página: `guqin.html` es donde está el tablero, y al
 * navegar se lleva el host de Lua (con su contador de pasos a cero), así que las
 * medidas de arriba no se mezclan con ésta.
 */
await cdp.send("Page.navigate", { url: url.replace("cantones.html", "guqin.html") });
await wait(1600);
const tableroHay = await evaluate(cdp, `!!document.querySelector(".rcaja") && !!window.__lua`);
if (tableroHay) {
  const antesJuego = await pasosLua();
  await cdp.send("Page.bringToFront");
  // `llevar` antes de medir: la página tiene desplazamiento suave, así que las
  // coordenadas se leen después de que haya terminado de bajar hasta el tablero.
  await llevar(".rplay");
  await wait(900);
  const centroJuego = await centro(".rplay");
  if (centroJuego) {
    await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: centroJuego.x, y: centroJuego.y, button: "left", clickCount: 1 });
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: centroJuego.x, y: centroJuego.y, button: "left" });
    await wait(400);
  }
  const enJuego = await evaluate(cdp, `document.querySelector(".rcaja")?.classList.contains("juego")`);
  /*
   * Qué tecla hay que pulsar **lo dice la página**: la primera nota de «La
   * escalera» es la cuerda 2, no la 1, y una prueba que dé por supuesta la 1
   * suspende un juego que funciona (pasó: se pulsó la 1 y el marcador se quedó
   * en 0). Se leen `data-c` y `data-t` de la ficha que se juega.
   *
   * Y el instante tampoco se espera a ojo: se mira `--reloj` (lo escribe el
   * propio programa) hasta que la nota está a punto de cruzar la línea. Así la
   * prueba no depende de cuántos cuadros haya dado el navegador en 1,5 s, que es
   * lo que hacía que el gasto oscilara y el tope saltara.
   */
  const primera = JSON.parse(await evaluate(cdp, `(() => {
    const n = document.querySelector(".rpista.enjuego .rn");
    return JSON.stringify({ c: n?.getAttribute("data-c"), t: Number(n?.getAttribute("data-t") ?? NaN) });
  })()`));
  const tecla = String(primera.c);
  const relojDe = `Number(getComputedStyle(document.querySelector(".rcaja")).getPropertyValue("--reloj").trim())`;
  let relojGolpe = null;
  for (let i = 0; i < 120; i++) {
    relojGolpe = await evaluate(cdp, relojDe);
    if (Number.isFinite(relojGolpe) && relojGolpe >= primera.t - 60) break;
    await wait(25);
  }
  for (const type of ["keyDown", "keyUp"]) {
    await cdp.send("Input.dispatchKeyEvent", { type, key: tecla, text: tecla, windowsVirtualKeyCode: 48 + Number(tecla) });
  }
  await wait(250);
  const lectura = JSON.parse(await evaluate(cdp, `JSON.stringify({
    ok: document.querySelector(".rv-ok")?.textContent,
    miss: document.querySelector(".rv-miss")?.textContent,
    racha: document.querySelector(".rv-racha")?.textContent,
    mejor: document.querySelector(".rv-mejor")?.textContent,
    reloj: getComputedStyle(document.querySelector(".rcaja")).getPropertyValue("--reloj").trim(),
    guardado: localStorage.getItem("qin.ritmo.mejor"),
  })`));
  const gastoJuego = (await pasosLua()) - antesJuego;
  prueba(
    "el juego de notas (guqin.html)",
    enJuego === true && lectura.ok === "1" && lectura.racha === "1" && lectura.reloj !== "",
    `empezó=${enJuego} · tecla ${tecla} (cuerda de la primera nota) · aciertos ${lectura.ok} · racha ${lectura.racha} · fallos ${lectura.miss} · ` +
      `reloj ${lectura.reloj} · mejor guardado ${lectura.guardado}`,
    presupuesto(
      "una partida de juego",
      gastoJuego,
      TOPES.juego,
      "medido 771: empezar, la caída entera hasta la primera nota (25 cuadros de 60 ms), una tecla y pintar el marcador; el doble, porque cada cuadro revisa las notas que quedan",
    ),
  );

  // Y que la nota que se pasa sola se cuente sin tocar nada: eso es lo que el
  // DOM de juguete ya prueba y aquí se ve en el navegador real.
  const antesOlvido = await pasosLua();
  await wait(1400);
  const trasOlvido = JSON.parse(await evaluate(cdp, `JSON.stringify({
    miss: Number(document.querySelector(".rv-miss")?.textContent ?? "0"),
    aviso: document.querySelector(".rsilencio")?.textContent ?? "",
  })`));
  const gastoOlvido = (await pasosLua()) - antesOlvido;
  prueba(
    "la nota que se pasa cuenta sola",
    trasOlvido.miss > 0,
    `sin tocar nada, fallos ${trasOlvido.miss} tras 1,4 s (${JSON.stringify(trasOlvido.aviso.slice(0, 40))})`,
    presupuesto("cuadros sin teclas", gastoOlvido, TOPES.olvido, "medido 437: veintitrés cuadros con la pista viva, sin eventos de teclado"),
  );
  await evaluate(cdp, `(() => { const b = document.querySelector(".rplay"); if (b) b.click(); return true; })()`);
  await wait(300);

  /*
   * Y en el móvil, que es donde el tablero se juega de verdad: no hay teclas
   * `1`–`7`, así que tocar una calle tiene que contar como pulsar su cuerda.
   * Se emula el ancho de la maqueta vertical y se toca con dedos de verdad
   * (`Input.dispatchTouchEvent`), no con `click()`, que no prueba el gesto.
   *
   * La calle se calcula desde el rectángulo real de la caja: el ancho cambia al
   * emular el móvil y una coordenada fija caería en otra cuerda (o fuera).
   */
  const antesToque = await pasosLua();
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await wait(500);
  await llevar(".rplay");
  await wait(700);
  const centroBoton = await centro(".rplay");
  if (centroBoton) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: centroBoton.x, y: centroBoton.y, radiusX: 8, radiusY: 8, force: 1, id: 1 }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await wait(400);
  }
  const primeraToque = JSON.parse(await evaluate(cdp, `(() => {
    const n = document.querySelector(".rpista.enjuego .rn");
    return JSON.stringify({ c: Number(n?.getAttribute("data-c")), t: Number(n?.getAttribute("data-t") ?? NaN) });
  })()`));
  for (let i = 0; i < 120; i++) {
    const rel = await evaluate(cdp, relojDe);
    if (Number.isFinite(rel) && rel >= primeraToque.t - 180) break;
    await wait(25);
  }
  const cajaToque = JSON.parse(await evaluate(cdp, `(() => {
    const b = document.querySelector(".rcaja").getBoundingClientRect();
    return JSON.stringify({ x: b.x, y: b.y, w: b.width, h: b.height });
  })()`));
  const dedo = {
    x: Math.round(cajaToque.x + cajaToque.w * ((primeraToque.c - 0.5) / 7)),
    y: Math.round(cajaToque.y + cajaToque.h * 0.55),
  };
  const marcosAntes = await evaluate(cdp, `document.querySelectorAll("iframe").length`);
  const srcsAntes = await evaluate(cdp, `JSON.stringify([...document.querySelectorAll("iframe")].map((f) => f.getAttribute("src")))`);
  for (const type of ["touchStart", "touchEnd"]) {
    await cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchStart" ? [{ x: dedo.x, y: dedo.y, radiusX: 8, radiusY: 8, force: 1, id: 2 }] : [] });
    await wait(40);
  }
  await wait(300);
  const trasToque = JSON.parse(await evaluate(cdp, `JSON.stringify({
    ok: document.querySelector(".rv-ok")?.textContent,
    racha: document.querySelector(".rv-racha")?.textContent,
    juego: document.querySelector(".rcaja")?.classList.contains("juego"),
    marcos: document.querySelectorAll("iframe").length,
    srcs: JSON.stringify([...document.querySelectorAll("iframe")].map((f) => f.getAttribute("src"))),
    desborde: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
  })`));
  const gastoToque = (await pasosLua()) - antesToque;
  prueba(
    "el juego con el dedo (390 px)",
    trasToque.juego === true && trasToque.ok === "1" && trasToque.marcos === marcosAntes && trasToque.srcs === srcsAntes && trasToque.desborde === false,
    `partida viva=${trasToque.juego}; calle ${primeraToque.c} da acierto ${trasToque.ok} y racha ${trasToque.racha}; ` +
      `${trasToque.marcos} marcos (el guqin no usa ninguno) y sin desborde horizontal`,
    presupuesto(
      "el juego en el móvil",
      gastoToque,
      TOPES.juegoMovil,
      "medido 520: empezar con un toque, caer hasta la primera nota y tocarla; el gesto no cuesta más que la tecla",
    ),
  );
  /*
   * El modo **concierto**, en el navegador de verdad: elegirlo, ver que cambia el
   * marcador, acertar una nota con tecla y comprobar que suma puntos con combo.
   * Lo que no se puede probar aquí es la derrota sin esperar diez segundos; para
   * eso está `test-dom`, que lleva el reloj a mano.
   */
  await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: false });
  await cdp.send("Emulation.clearDeviceMetricsOverride");
  await wait(300);
  const antesConcierto = await pasosLua();
  // Colocar el radio sin scroll suave para medirlo ya estable; su selección se
  // prueba con un clic CDP, que es el que debe disparar el `change` del programa.
  await evaluate(cdp, `document.querySelector("#modo-concierto")?.scrollIntoView({ behavior: "instant", block: "center" })`);
  await wait(300);
  // El bloque táctil anterior puede dejar la pestaña sin foco en Chromium.
  await cdp.send("Page.bringToFront");
  const cModo = await centro("#modo-concierto");
  await evaluate(cdp, `(() => {
    window.__modoCambio = false;
    window.__modoEventos = [];
    window.__modoEventosDoc = [];
    for (const tipo of ["pointerdown", "mousedown", "mouseup", "click", "change"]) {
      document.querySelector("#modo-concierto")?.addEventListener(tipo, () => window.__modoEventos.push(tipo));
      document.addEventListener(tipo, (ev) => window.__modoEventosDoc.push(tipo + ":" + (ev.target?.id || ev.target?.tagName || "")), true);
    }
    document.querySelector("#modo-concierto")?.addEventListener("change", () => { window.__modoCambio = true; }, { once: true });
    return true;
  })()`);
  if (cModo) {
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: cModo.x, y: cModo.y, buttons: 0 });
    await wait(50);
    await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: cModo.x, y: cModo.y, button: "left", buttons: 1, clickCount: 1 });
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: cModo.x, y: cModo.y, button: "left", buttons: 0, clickCount: 1 });
  }
  await wait(350);
  const estadoClicModo = JSON.parse(await evaluate(cdp, `JSON.stringify((() => {
    const r = document.querySelector("#modo-concierto").getBoundingClientRect();
    const p = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return {
      checked: document.querySelector("#modo-concierto").checked,
      disabled: document.querySelector("#modo-concierto").matches(":disabled"),
      change: window.__modoCambio,
      events: window.__modoEventos,
      documentEvents: window.__modoEventosDoc,
      focus: document.hasFocus(),
      visibility: document.visibilityState,
      scrollY: window.scrollY,
      active: document.activeElement?.id ?? "",
      target: p ? [p.tagName, p.id, String(p.className)] : null,
      rect: [r.x, r.y, r.width, r.height],
    };
  })())`));
  await llevar(".rplay");
  await wait(250);
  const marcadorConcierto = JSON.parse(await evaluate(cdp, `JSON.stringify({
    practica: getComputedStyle(document.querySelector(".rm-practica")).display,
    concierto: getComputedStyle(document.querySelector(".rm-concierto")).display,
    vidas: document.querySelector(".rv-vidas")?.textContent,
    mult: document.querySelector(".rv-mult")?.textContent,
    record: document.querySelector(".rv-record")?.textContent,
  })`));
  await evaluate(cdp, `document.querySelector(".rplay").click()`);
  const primeraConcierto = JSON.parse(
    await evaluate(cdp, `(() => {
      const n = document.querySelector(".rpista.enjuego .rn");
      return JSON.stringify({ c: Number(n?.getAttribute("data-c")), t: Number(n?.getAttribute("data-t") ?? NaN) });
    })()`),
  );
  for (let i = 0; i < 200; i++) {
    const rel = await evaluate(cdp, relojDe);
    if (Number.isFinite(rel) && rel >= primeraConcierto.t) break;
    await wait(10);
  }
  const teclaConcierto = String(primeraConcierto.c);
  for (const type of ["keyDown", "keyUp"]) {
    await cdp.send("Input.dispatchKeyEvent", { type, key: teclaConcierto, text: teclaConcierto, windowsVirtualKeyCode: 48 + Number(teclaConcierto) });
  }
  await wait(250);
  const trasConcierto = JSON.parse(
    await evaluate(cdp, `JSON.stringify({
      puntos: Number(document.querySelector(".rv-puntos")?.textContent ?? "0"),
      combo: document.querySelector(".rv-mult")?.textContent,
      vidas: document.querySelector(".rv-vidas")?.textContent,
      aviso: document.querySelector(".rsilencio")?.textContent ?? "",
    })`),
  );
  const gastoConcierto = (await pasosLua()) - antesConcierto;
  prueba(
    "el modo concierto (guqin.html)",
    estadoClicModo.checked &&
      estadoClicModo.change &&
      marcadorConcierto.practica === "none" &&
      marcadorConcierto.concierto !== "none" &&
      marcadorConcierto.vidas === "♥♥♥" &&
      trasConcierto.puntos > 0 &&
      trasConcierto.combo === "×2" &&
      trasConcierto.vidas === "♥♥♥",
    `elegir concierto cambia el marcador (práctica ${marcadorConcierto.practica}, concierto ${marcadorConcierto.concierto}); ` +
      `${estadoClicModo.checked && estadoClicModo.change ? "" : `radio=${JSON.stringify(estadoClicModo)}; `}` +
      `tres vidas y la tecla ${teclaConcierto} suma ` +
      `${trasConcierto.puntos} puntos, deja el combo en ${trasConcierto.combo} y no toca las vidas`,
    presupuesto(
      "elegir concierto y acertar",
      gastoConcierto,
      TOPES.concierto,
      "medido ~2400: cambiar de modo (rehacer la lista) y caer hasta la primera nota con el fotograma a 16 ms",
    ),
  );
  await evaluate(cdp, `(() => {
    const caja = document.querySelector(".rcaja");
    const b = document.querySelector(".rplay");
    if (caja && b && caja.classList.contains("juego")) b.click();
    return true;
  })()`);
  await wait(300);
  // Parar la partida si sigue viva antes de devolver la maqueta al ancho normal.
  await evaluate(cdp, `(() => {
    const caja = document.querySelector(".rcaja");
    const b = document.querySelector(".rplay");
    if (caja && b && caja.classList.contains("juego")) b.click();
    return true;
  })()`);
  await wait(300);
} else {
  prueba("el juego de notas (guqin.html)", false, "no hay tablero en la página (¿se renderizó guqin.html?)");
}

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
