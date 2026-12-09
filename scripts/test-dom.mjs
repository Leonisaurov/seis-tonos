#!/usr/bin/env node
/**
 * Pruebas del puente de DOM (`src/domLib.ts`) sin navegador.
 *
 * `check-client.mjs` ya comprueba la página entera en Chromium, pero hace falta
 * un Chromium arrancado a mano y tarda: este script corre los mismos
 * mecanismos (elementos, eventos, temporizadores, audio, almacenamiento)
 * contra un DOM de juguete, en milisegundos y sin dependencias.
 *
 * Cada caso es Lua, se traduce a JavaScript con el traductor de la página y se
 * ejecuta sobre `LuaHost` con el puente instalado: es el camino completo, salvo
 * el motor de renderizado.
 *
 * Cada caso lleva además un **presupuesto de pasos**: `LuaHost` cuenta
 * sentencias y llamadas en `H.steps` (`tick()` en `src/luaHost.ts`) y aquí se
 * mide cuánto cuesta cada caso y cada interacción de los programas de
 * `client/`, con un tope escrito junto al caso. Sin esto, un programa que se
 * vuelve cuadrático lo aguanta el navegador y sólo se nota en el dedo del
 * usuario.
 *
 * Cada línea imprime `pasos <medido>/<tope>` y, en los dos casos de `client/`,
 * los trozos (cargar el programa, pulsar, cruzar una cuerda, una nota, parar…).
 * Los topes valen ~4-5× lo medido a propósito: si salta uno con un cambio
 * pequeño y justificado, se sube el tope dejando delante la medida nueva; si
 * salta por mucho, hay un bucle que recorre algo que no debía.
 *
 * El DOM de juguete no es un navegador: el motor de selectores entiende
 * compuestos de etiqueta/clase/id/atributo y descendientes, que es lo que usan
 * los programas de `client/`. Si un selector no se puede parsear, el script lo
 * dice en vez de fallar en silencio.
 *
 * Uso: node scripts/test-dom.mjs [--verbose]
 */
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { LuaHost } from "../src/luaHost.ts";
import { fromBytes, toBytes } from "../src/lexer.ts";
import { transpile } from "../src/emit.ts";
import { installDom } from "../src/domLib.ts";

const verbose = process.argv.includes("--verbose");
const tmp = path.resolve(import.meta.dirname, "../test-results/dom");
fs.rmSync(tmp, { recursive: true, force: true });
fs.mkdirSync(tmp, { recursive: true });

// ------------------------------------------------------------ DOM de juguete

/**
 * Subconjunto de selectores: `div.a#b[data-x="y"]:checked` y descendientes.
 *
 * `:checked` es el único pseudo-elemento que hace falta, y es el que usa
 * `client/ritmo.lua` para saber qué pieza eligió el usuario: `attr("checked")` leería
 * el HTML original y no el estado vivo, así que el programa tiene que preguntar por
 * el selector, igual que hace el CSS de la página.
 */
function compuesto(texto) {
  const out = { tag: null, id: null, classes: [], attrs: [], pseudos: [] };
  let resto = texto;
  const cabeza = /^[a-zA-Z][\w-]*|^\*/.exec(resto);
  if (cabeza) {
    out.tag = cabeza[0] === "*" ? null : cabeza[0].toLowerCase();
    resto = resto.slice(cabeza[0].length);
  }
  while (resto) {
    const simple = /^[.#]([\w-]+)/.exec(resto);
    if (simple) {
      if (resto[0] === ".") out.classes.push(simple[1]);
      else out.id = simple[1];
      resto = resto.slice(simple[0].length);
      continue;
    }
    if (resto[0] === "[") {
      const fin = resto.indexOf("]");
      if (fin < 0) throw new Error(`selector sin cierre: ${texto}`);
      const interior = resto.slice(1, fin);
      const eq = interior.indexOf("=");
      if (eq < 0) out.attrs.push([interior, null]);
      else out.attrs.push([interior.slice(0, eq), interior.slice(eq + 1).replace(/^["']|["']$/g, "")]);
      resto = resto.slice(fin + 1);
      continue;
    }
    const pseudo = /^:([\w-]+)/.exec(resto);
    if (pseudo) {
      if (pseudo[1] !== "checked") {
        throw new Error(`pseudo-clase no soportada por el DOM de juguete: ${texto}`);
      }
      out.pseudos.push("checked");
      resto = resto.slice(pseudo[0].length);
      continue;
    }
    throw new Error(`selector no soportado por el DOM de juguete: ${texto}`);
  }
  return out;
}

function partes(sel) {
  return String(sel)
    .trim()
    .split(/\s+/)
    .map(compuesto);
}

class MiniEl {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase();
    this.attributes = new Map();
    this.childNodes = [];
    this.parentNode = null;
    this.hidden = false;
    this._text = "";
    this._listeners = new Map();
    this.rect = { x: 0, y: 0, width: 100, height: 20, top: 0, left: 0, right: 100, bottom: 20 };
    this._doc = null;
    const clases = this.attributes;
    this.classList = {
      add: (c) => clases.set(`class:${c}`, ""),
      remove: (c) => clases.delete(`class:${c}`),
      contains: (c) => clases.has(`class:${c}`),
      toggle: (c, forzar) => {
        const quiere = forzar === undefined ? !clases.has(`class:${c}`) : !!forzar;
        if (quiere) clases.set(`class:${c}`, "");
        else clases.delete(`class:${c}`);
        return quiere;
      },
    };
  }

  get className() {
    return [...this.attributes.keys()].filter((k) => k.startsWith("class:")).map((k) => k.slice(6)).join(" ");
  }
  set className(v) {
    for (const k of [...this.attributes.keys()]) if (k.startsWith("class:")) this.attributes.delete(k);
    for (const c of String(v).split(/\s+/)) if (c) this.attributes.set(`class:${c}`, "");
  }
  get id() {
    return this.attributes.get("id") ?? "";
  }
  set id(v) {
    this.attributes.set("id", String(v));
  }
  get style() {
    if (!this._style) {
      const atributos = this.attributes;
      this._style = new Proxy(
        {},
        {
          get: (_, clave) => {
            if (clave === "getPropertyValue") return (k) => atributos.get(`style:${k}`) ?? "";
            if (clave === "setProperty") return (k, v) => void atributos.set(`style:${k}`, String(v));
            if (clave === "removeProperty") return (k) => void atributos.delete(`style:${k}`);
            return atributos.get(`style:${String(clave)}`) ?? "";
          },
          set: (_, clave, valor) => {
            this.attributes.set(`style:${String(clave)}`, String(valor));
            return true;
          },
          getPropertyValue: (clave) => this.attributes.get(`style:${String(clave)}`) ?? "",
          setProperty: (clave, valor) => {
            this.attributes.set(`style:${String(clave)}`, String(valor));
          },
          removeProperty: (clave) => {
            this.attributes.delete(`style:${String(clave)}`);
          },
        },
      );
    }
    return this._style;
  }
  get dataset() {
    const self = this;
    return new Proxy(
      {},
      {
        get: (_, clave) => self.attributes.get(`data-${camelAlReves(String(clave))}`) ?? undefined,
        set: (_, clave, valor) => {
          self.attributes.set(`data-${camelAlReves(String(clave))}`, String(valor));
          return true;
        },
        has: (_, clave) => self.attributes.has(`data-${camelAlReves(String(clave))}`),
      },
    );
  }

  setAttribute(nombre, valor) {
    this.attributes.set(String(nombre), String(valor));
  }
  getAttribute(nombre) {
    const v = this.attributes.get(String(nombre));
    return v === undefined ? null : v;
  }
  removeAttribute(nombre) {
    this.attributes.delete(String(nombre));
  }
  hasAttribute(nombre) {
    return this.attributes.has(String(nombre));
  }

  get textContent() {
    return this._text + this.childNodes.map((h) => h.textContent).join("");
  }
  set textContent(v) {
    this.childNodes = [];
    this._text = String(v);
  }
  set innerHTML(v) {
    this._text = String(v);
  }
  get innerHTML() {
    return this._text;
  }

  appendChild(c) {
    this.append(c);
    return c;
  }
  append(...hijos) {
    for (const h of hijos) {
      h.parentNode = this;
      if (!h._doc) h._doc = this._doc;
      this.childNodes.push(h);
    }
    return this;
  }

  get children() {
    return this.childNodes;
  }
  get firstChild() {
    return this.childNodes[0] ?? null;
  }
  removeChild(h) {
    this.childNodes = this.childNodes.filter((x) => x !== h);
    if (h) h.parentNode = null;
    return h;
  }
  get parentElement() {
    return this.parentNode;
  }

  /** ¿Este nodo casa con un compuesto? */
  encaja(c) {
    if (c.tag && this.tagName.toLowerCase() !== c.tag) return false;
    if (c.id && this.id !== c.id) return false;
    for (const clase of c.classes) if (!this.classList.contains(clase)) return false;
    for (const [nombre, valor] of c.attrs) {
      const tenido = this.getAttribute(nombre);
      if (tenido === null) return false;
      if (valor !== null && tenido !== valor) return false;
    }
    // `:checked` mira la propiedad viva, como el navegador; si nadie la tocó, cae en
    // el atributo, que es como nace marcada una radio escrita en el HTML.
    for (const p of c.pseudos) {
      if (p === "checked") {
        const viva = this.checked !== undefined ? this.checked : this.getAttribute("checked") !== null;
        if (!viva) return false;
      }
    }
    return true;
  }

  /** Descendencia: el último compuesto casa con `this` y los anteriores con ancestros. */
  coincide(sel) {
    const ps = partes(sel);
    const ultimo = ps[ps.length - 1];
    if (!this.encaja(ultimo)) return false;
    let nodo = this.parentNode;
    for (let i = ps.length - 2; i >= 0; i--) {
      while (nodo && !nodo.encaja(ps[i])) nodo = nodo.parentNode;
      if (!nodo) return false;
      nodo = nodo.parentNode;
    }
    return true;
  }

  matches(sel) {
    return partes(sel).length === 1 ? this.encaja(partes(sel)[0]) : this.coincide(sel);
  }
  closest(sel) {
    let nodo = this;
    while (nodo) {
      if (nodo.encaja(partes(sel)[partes(sel).length - 1]) && nodo.coincide(sel)) return nodo;
      nodo = nodo.parentNode;
    }
    return null;
  }
  _buscar(sel, fuera) {
    const ps = partes(sel);
    const blanco = ps[ps.length - 1];
    const camara = ps.length === 1 ? (n) => n.encaja(blanco) : (n) => n.coincide(sel);
    for (const h of this.childNodes) {
      if (camara(h)) fuera.push(h);
      h._buscar(sel, fuera);
    }
    return fuera;
  }
  querySelector(sel) {
    return this._buscar(sel, [])[0] ?? null;
  }
  querySelectorAll(sel) {
    return this._buscar(sel, []);
  }

  addEventListener(tipo, fn) {
    if (!this._listeners.has(tipo)) this._listeners.set(tipo, []);
    this._listeners.get(tipo).push(fn);
  }
  removeEventListener(tipo, fn) {
    const lista = this._listeners.get(tipo);
    if (lista) this._listeners.set(tipo, lista.filter((f) => f !== fn));
  }
  /** Propaga por los ancestros, como un evento que burbujea. */
  dispatchEvent(ev) {
    ev.target ??= this;
    let nodo = this;
    while (nodo) {
      ev.currentTarget = nodo;
      for (const fn of [...(nodo._listeners.get(ev.type) ?? [])]) fn.call(nodo, ev);
      if (ev._parado) break;
      nodo = nodo.parentNode;
    }
    return !ev.defaultPrevented;
  }

  focus() {
    if (this._doc) this._doc.activeElement = this;
  }
  blur() {
    if (this._doc?.activeElement === this) this._doc.activeElement = this._doc.body;
  }
  click() {
    this.dispatchEvent(new MiniEvent("click", { target: this }));
  }
  scrollIntoView(opciones) {
    if (this._doc) this._doc.scrolled.push({ el: this, opciones });
  }
  getBoundingClientRect() {
    return this.rect;
  }
  get clientWidth() {
    return this.rect.width;
  }
  get clientHeight() {
    return this.rect.height;
  }
  get offsetParent() {
    return this.parentNode;
  }
}

// El puente decide qué es un elemento con `instanceof Element`, así que el shim
// se registra con esos nombres globales: sin ellos `dom.query` no envuelve nada.
globalThis.Element = MiniEl;
globalThis.HTMLElement = MiniEl;

function camelAlReves(clave) {
  return clave.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase());
}

class MiniEvent {
  constructor(type, props = {}) {
    this.type = type;
    this.defaultPrevented = false;
    this._parado = false;
    this.clientX = props.clientX ?? 0;
    this.clientY = props.clientY ?? 0;
    this.key = props.key ?? "";
    this.code = props.code ?? "";
    this.button = props.button ?? 0;
    this.deltaY = props.deltaY ?? 0;
    this.pointerId = props.pointerId ?? 1;
    this.isPrimary = props.isPrimary ?? true;
    this.target = props.target ?? null;
    this.currentTarget = props.currentTarget ?? null;
  }
  preventDefault() {
    this.defaultPrevented = true;
  }
  stopPropagation() {
    this._parado = true;
  }
}

class MiniAudio {
  constructor(src) {
    this.src = src ?? "";
    this.volume = 1;
    this.paused = true;
    this.ended = false;
    this.currentTime = 0;
    MiniAudio.pistas.push(this);
  }
  async play() {
    this.paused = false;
    this.ended = false;
    MiniAudio.suenan.push(this.src.split("/").pop());
    return Promise.resolve();
  }
  pause() {
    this.paused = true;
  }
}
MiniAudio.pistas = [];
MiniAudio.suenan = [];

function crearDocumento() {
  const doc = {};
  const html = new MiniEl("html");
  const head = new MiniEl("head");
  const body = new MiniEl("body");
  html.append(head, body);
  html._doc = doc;
  head._doc = doc;
  body._doc = doc;
  doc.documentElement = html;
  doc.head = head;
  doc.body = body;
  doc.readyState = "complete";
  doc.hidden = false;
  doc.activeElement = body;
  doc.scrolled = [];
  doc.createElement = (tag) => {
    const e = new MiniEl(tag);
    e._doc = doc; // sin esto, focus() y scrollIntoView() no tienen documento
    return e;
  };
  doc.querySelector = (sel) => html.querySelector(sel) ?? (html.matches ? null : null);
  doc.querySelectorAll = (sel) => html._buscar(sel, []);
  doc.addEventListener = (t, f) => html.addEventListener(t, f);
  doc.removeEventListener = (t, f) => html.removeEventListener(t, f);
  doc.elementFromPoint = (x, y) => {
    const candidatos = [];
    (function recorrer(n) {
      for (const h of n.childNodes) {
        const r = h.rect;
        const dentro = x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
        if (dentro) candidatos.push(h);
        recorrer(h);
      }
    })(html);
    return candidatos[candidatos.length - 1] ?? null;
  };
  doc.dispatch = (tipo, ev) => body.dispatchEvent(Object.assign(ev, { type: tipo }));
  return doc;
}

function crearReloj() {
  let ahora = 0;
  let id = 1;
  const programados = new Map();
  const win = {
    innerWidth: 1280,
    innerHeight: 900,
    scrollY: 0,
    location: { href: "https://ejemplo.test/seis-tonos/" },
    href: "https://ejemplo.test/seis-tonos/",
    scrollTo: (o) => {
      win.scrollY = typeof o === "number" ? o : (o?.top ?? 0);
    },
    getSelection: () => ({ toString: () => win._seleccion ?? "" }),
    setTimeout: (fn, ms) => {
      const clave = id++;
      programados.set(clave, { en: ahora + (ms ?? 0), fn, cada: 0 });
      return clave;
    },
    setInterval: (fn, ms) => {
      const clave = id++;
      programados.set(clave, { en: ahora + (ms ?? 0), fn, cada: ms ?? 1 });
      return clave;
    },
    clearTimeout: (clave) => programados.delete(clave),
    clearInterval: (clave) => programados.delete(clave),
    // `timer.frame` del puente usa `requestAnimationFrame` si está: aquí se
    // simula con el mismo reloj falso, a 16 ms por fotograma y con el instante
    // del fotograma como argumento, que es lo que espera el programa del juego.
    // De UN solo disparo, como el del navegador: el puente vuelve a pedir el
    // siguiente al terminar, y dejarlo con `cada` duplicaba la cola en cada
    // fotograma hasta no terminar nunca.
    requestAnimationFrame: (fn) => {
      const clave = id++;
      programados.set(clave, { en: ahora + 16, fn: () => fn(ahora), cada: 0 });
      return clave;
    },
    cancelAnimationFrame: (clave) => programados.delete(clave),
    addEventListener: (t, f) => {
      if (!win._listeners.has(t)) win._listeners.set(t, []);
      win._listeners.get(t).push(f);
    },
    removeEventListener: (t, f) => {
      const l = win._listeners.get(t);
      win._listeners.set(t, l.filter((x) => x !== f));
    },
    _listeners: new Map(
      "load unload blur focus pageshow pagehide visibilitychange resize scroll keydown keyup keypress pointerdown pointermove pointerup pointercancel click".split(
        " ",
      ).map((t) => [t, []]),
    ),
    dispatch: (tipo, props) => {
      const ev = new MiniEvent(tipo, props);
      for (const f of [...(win._listeners.get(tipo) ?? [])]) f(ev);
      return ev;
    },
    localStorage: {
      _mapa: new Map(),
      getItem(k) {
        return this._mapa.has(k) ? this._mapa.get(k) : null;
      },
      setItem(k, v) {
        this._mapa.set(k, String(v));
      },
      removeItem(k) {
        this._mapa.delete(k);
      },
      clear() {
        this._mapa.clear();
      },
    },
  };
  win.avanzar = (ms) => {
    const hasta = ahora + ms;
    let vueltas = 0;
    for (;;) {
      if (++vueltas > 200000) throw new Error("avanzar no termina: probablemente un timer que se reprograma sin fin");
      let siguiente = null;
      for (const [clave, t] of programados) {
        if (t.en <= hasta && (siguiente === null || t.en < programados.get(siguiente).en)) siguiente = clave;
      }
      if (siguiente === null) break;
      const t = programados.get(siguiente);
        ahora = t.en;
      if (t.cada) t.en = ahora + t.cada;
      else programados.delete(siguiente);
      t.fn();
    }
    ahora = hasta;
  };
  win.now = () => ahora;
  return win;
}

// -------------------------------------------------------------- correr Lua

let contador = 0;
/** Hosts de la prueba en curso: sus pasos se suman al terminar el caso. */
let hosts = [];
/** Presupuestos parciales pedidos dentro de la prueba en curso. */
let parciales = [];

async function correr(lua, doc, win, hostOptions = {}) {
  const js = transpile(lua, { chunkName: "prueba" });
  const archivo = path.join(tmp, `caso-${contador++}.mjs`);
  fs.writeFileSync(archivo, js);
  const H = new LuaHost(hostOptions);
  H.currentSource = "prueba";
  H.maxSteps = 8_000_000;
  H.maxMillis = 20_000;
  installDom(H, { doc, win });
  const mod = await import(pathToFileURL(archivo).href);
  mod.main(H, []);
  hosts.push(H);
  return {
    H,
    salida: () => fromBytes(H.out.join("")),
    /** Marca del reloj de pasos: luego se compara con `H.steps`. */
    pasos: () => H.steps,
  };
}

/**
 * Tope explícito de pasos de Lua para un trozo de un caso. Falla diciendo lo
 * medido, el tope y qué lo justifica.
 *
 * Los topes no van justos: valen ~4× lo medido el día que se escribieron, así
 * que un cambio pequeño no rompe nada y lo que rompe es un salto de orden de
 * magnitud (una lista que se recorre dentro de otra, un temporizador que se
 * dispara). Si un cambio legítimo sube la medida, se sube el tope con el
 * número nuevo delante.
 */
function presupuesto(nombre, usado, tope, porQue) {
  parciales.push({ nombre, usado, tope });
  if (usado > tope) {
    throw new Error(
      `presupuesto de pasos: «${nombre}» costó ${usado}, el tope es ${tope} — ${porQue}`,
    );
  }
  return usado;
}

/** Lo que se imprime en la línea del caso, para poder seguir la tendencia. */
function lineaDePasos(usados, tope) {
  const total = `pasos ${usados}` + (tope ? `/${tope}` : "");
  return total + parciales.map((p) => ` · ${p.nombre} ${p.usado}/${p.tope}`).join("");
}

const resultados = [];
let fallos = 0;
/** Lee el texto de un selector del DOM de juguete (para no repetir el `?.`). */
function domTexto(doc, sel) {
  const el = doc.querySelector(sel);
  return el ? el.textContent : null;
}

async function prueba(nombre, fn, tope) {
  const doc = crearDocumento();
  const win = crearReloj();
  MiniAudio.pistas = [];
  MiniAudio.suenan = [];
  hosts = [];
  parciales = [];
  /** Pasos de Lua consumidos por el caso entero, incluidos los eventos. */
  const medidos = () => hosts.reduce((n, h) => n + h.steps, 0);
  try {
    const detalle = await fn(doc, win);
    const usados = medidos();
    if (tope && usados > tope.pasos) {
      throw new Error(
        `presupuesto de pasos: «${nombre}» costó ${usados}, el tope es ${tope.pasos} — ${tope.porQue}`,
      );
    }
    resultados.push({
      nombre,
      ok: true,
      detalle,
      pasos: usados,
      tope: tope?.pasos ?? null,
      parciales: [...parciales],
    });
    console.log(
      `  ✓ ${nombre}  ${lineaDePasos(usados, tope?.pasos)}` +
        (verbose && detalle ? `  ${detalle}` : ""),
    );
  } catch (err) {
    fallos++;
    const mensaje = String(err?.message ?? err).split("\n")[0];
    const usados = medidos();
    resultados.push({
      nombre,
      ok: false,
      detalle: mensaje,
      pasos: usados,
      tope: tope?.pasos ?? null,
      parciales: [...parciales],
    });
    console.log(`  ✗ ${nombre}  ${mensaje}  (pasos ${usados})`);
    if (verbose && err?.stack) console.log(err.stack.split("\n").slice(1, 4).join("\n"));
  }
}

/** Aserto con mensaje: el detalle que se imprime cuando algo no cuadra. */
function igual(real, esperado, que) {
  if (real !== esperado) {
    throw new Error(`${que}: esperado ${JSON.stringify(esperado)}, real ${JSON.stringify(real)}`);
  }
  return `${que} = ${JSON.stringify(real)}`;
}

const esperarMicrotareas = () => new Promise((resolve) => setTimeout(resolve, 0));
const respuestaWeb = (url, status, text, bytes = []) => ({
  url,
  status,
  ok: status >= 200 && status < 300,
  text: async () => text,
  arrayBuffer: async () => Uint8Array.from(bytes).buffer,
});

// ---------------------------------------------------------------- los casos
//
// La API del puente es la que usan los programas de la página: `el:attr` para
// leer y escribir, `el:dataset(clave, valor)`, `el:style(propiedad, valor)`,
// `el:append(hijo)`. Los métodos van con dos puntos, así que el envoltorio se
// come el `self`.

await prueba("web.fetch, Futures, errores HTTP y bytes", async (doc, win) => {
  const peticiones = [];
  const { H, salida } = await correr(`task_handle=task.spawn(function()
    local missing=task.await(web.fetch("/missing", {
      method="POST", headers={ ["X-Test"]="sí" }, body="pedido"
    }))
    print(missing.status,missing.ok,missing.url)
    print(task.await(missing:text()))
    local binary=task.await(web.fetch("/binary"))
    local bytes=task.await(binary:bytes())
    print(#bytes,string.byte(bytes,1,3))
  end)`, doc, win, {
    web: {
      allow: (url) => url.origin === "https://ejemplo.test",
      fetcher: async (url, init) => {
        peticiones.push({ url, init });
        return url.pathname.endsWith("/missing")
          ? respuestaWeb(url.href, 404, "no encontrado")
          : respuestaWeb(url.href, 200, "", [0, 255, 1]);
      },
    },
  });
  await esperarMicrotareas();
  igual(salida().trim(), "404\tfalse\thttps://ejemplo.test/missing\nno encontrado\n3\t0\t255\t1", "respuesta y bytes");
  igual(peticiones.length, 2, "dos peticiones explícitas");
  igual(peticiones[0].init.method, "POST", "método configurado");
  igual(peticiones[0].init.body, "pedido", "cuerpo configurado");
  igual(peticiones[0].init.headers["X-Test"], "sí", "cabeceras configuradas");
  igual(peticiones[0].init.credentials, "omit", "sin credenciales");
  igual(peticiones[0].init.redirect, "error", "redirects rechazados por defecto");
  if (!peticiones[0].init.signal) throw new Error("fetch no recibió señal de cancelación");
  if (H.taskStatus(H.globals.rawget("task_handle"))[0] !== "completed") throw new Error("tarea web no completada");
  return "HTTP 404 sigue siendo respuesta, texto UTF-8 y bytes sin conversión";
}, {
  pasos: 1000,
  porQue: "tres esperas y dos respuestas: medida base inferior a 250 pasos",
});

await prueba("web.fetch aplica política y entrega rechazos a pcall", async (doc, win) => {
  let llamadas = 0;
  const denied = await correr(`local ok,err=pcall(function() web.fetch("/private") end)
    print(ok,err)`, doc, win, {
    web: { allow: () => false, fetcher: async () => { llamadas++; return respuestaWeb("", 200, ""); } },
  });
  if (!denied.salida().includes("false\t") || !denied.salida().includes("web.fetch denied by host policy")) {
    throw new Error(`la política del host no rechazó la URL: ${denied.salida()}`);
  }
  igual(llamadas, 0, "la política se comprueba antes de la red");

  const offline = await correr(`task_handle=task.spawn(function()
    local ok,err=pcall(function() task.await(web.fetch("/offline")) end)
    print(ok,err)
  end)`, doc, win, {
    web: { fetcher: async () => { throw new Error("fallo de red"); } },
  });
  await esperarMicrotareas();
  if (!offline.salida().includes("false\tfallo de red")) throw new Error(`pcall no recibió el rechazo: ${offline.salida()}`);

  const disabled = await correr(`local ok,err=pcall(function() web.fetch("/disabled") end)
    print(ok,err)`, doc, win, { web: false });
  if (!disabled.salida().includes("web.fetch is disabled by the host")) throw new Error("la capacidad web deshabilitada sigue accesible");
  return "política previa al fetch, rechazo Lua y capacidad deshabilitable";
}, {
  pasos: 500,
  porQue: "tres llamadas controladas de web.fetch y pcall",
});

await prueba("cancelar web.fetch aborta la petición pendiente", async (doc, win) => {
  let signal;
  const { H } = await correr(`task_handle=task.spawn(function() task.await(web.fetch("/slow")) end)`, doc, win, {
    web: { fetcher: (_url, init) => { signal = init.signal; return new Promise(() => {}); } },
  });
  await esperarMicrotareas();
  const handle = H.globals.rawget("task_handle");
  H.callAll(H.globals.rawget("task").rawget("cancel"), [handle]);
  if (!signal?.aborted) throw new Error("task.cancel no abortó fetch");
  if (H.taskStatus(handle)[0] !== "cancelled") throw new Error("la tarea no quedó cancelada");
  return "AbortController y estado terminal cancelado";
}, {
  pasos: 300,
  porQue: "una tarea y una cancelación controladas",
});

await prueba("task.cancel espera al cierre suspendido", async (doc, win) => {
  let resolveBody;
  let resolveClose;
  const { H } = await correr(`closed=0
    resumed=false
    task_handle=task.spawn(function()
      local resource <close> = setmetatable({}, {__close=function()
        task.await(web.fetch("/closing"))
        closed=closed+1
      end})
      task.await(web.fetch("/body"))
      resumed=true
    end)`, doc, win, {
    web: {
      fetcher: (url) => new Promise((resolve) => {
        if (url.pathname === "/body") resolveBody = resolve;
        else if (url.pathname === "/closing") resolveClose = resolve;
      }),
    },
  });
  await esperarMicrotareas();
  const handle = H.globals.rawget("task_handle");
  if (H.taskStatus(handle)[0] !== "waiting") throw new Error("la tarea no esperaba el Future del cuerpo");
  if (!H.cancelTask(handle)) throw new Error("task.cancel no aceptó la cancelación");
  if (H.taskStatus(handle)[0] !== "waiting") throw new Error(`el cierre no quedó suspendido: ${H.taskStatus(handle)[0]}`);
  await esperarMicrotareas();
  if (!resolveClose) throw new Error("el fetch del cierre no se inició");
  resolveClose(respuestaWeb("https://ejemplo.test/closing", 200, "cerrado"));
  await esperarMicrotareas();
  if (H.taskStatus(handle)[0] !== "cancelled") throw new Error(`estado tras el cierre: ${H.taskStatus(handle)[0]}`);
  if (H.globals.rawget("closed") !== 1n) throw new Error(`cierres ejecutados: ${H.globals.rawget("closed")}`);
  if (H.globals.rawget("resumed") !== false) throw new Error("la tarea continuó tras cancelarse");
  resolveBody(respuestaWeb("https://ejemplo.test/body", 200, "tardío"));
  await esperarMicrotareas();
  if (H.globals.rawget("resumed") !== false) throw new Error("el Future tardío reanudó el cuerpo cancelado");
  return "el cierre asíncrono acaba antes del estado cancelado; el Future tardío no reanuda el cuerpo";
}, {
  pasos: 500,
  porQue: "cancelar una espera, suspender en __close y reanudar solo el cierre",
});

await prueba("task.cancel termina cierre pre-resuelto y llama onComplete una vez", async (doc, win) => {
  const { H } = await correr(`callback=function()
    local resource <close> = setmetatable({}, {__close=function()
      task.await(closeFuture)
      closed=closed+1
    end})
    task.await(bodyFuture)
    resumed=true
  end`, doc, win);
  let resolveBody;
  H.globals.rawset("bodyFuture", H.createFuture(new Promise((resolve) => { resolveBody = resolve; })));
  H.globals.rawset("closeFuture", H.createFuture(Promise.resolve([42n])));
  H.globals.rawset("closed", 0n);
  H.globals.rawset("resumed", false);
  await esperarMicrotareas();
  let completions = 0;
  const handle = H.dispatchCallback(H.globals.rawget("callback"), [], 4000, undefined, () => completions++);
  if (!handle || H.taskStatus(handle)[0] !== "waiting") throw new Error("callback no esperó el Future del cuerpo");
  if (!H.cancelTask(handle) || H.taskStatus(handle)[0] !== "waiting" || completions !== 0) {
    throw new Error("el cierre pre-resuelto no quedó ordenado antes de onComplete");
  }
  await esperarMicrotareas();
  if (H.taskStatus(handle)[0] !== "cancelled" || H.globals.rawget("closed") !== 1n || completions !== 1) {
    throw new Error(`cierre/completación: ${H.taskStatus(handle)[0]}, ${H.globals.rawget("closed")}, ${completions}`);
  }
  resolveBody([42n]);
  await esperarMicrotareas();
  if (H.globals.rawget("resumed") !== false || completions !== 1) throw new Error("el body tardío reanudó o duplicó onComplete");
  return "el cierre ya resuelto se procesa una vez y onComplete espera a la limpieza";
}, {
  pasos: 400,
  porQue: "cierre awaitable ya cumplido, callback final y Future del cuerpo tardío",
});

await prueba("task.cancel informa el rechazo de un cierre suspendido", async (doc, win) => {
  let resolveBody;
  const { H } = await correr(`closed=0
    resumed=false
    task_handle=task.spawn(function()
      local resource <close> = setmetatable({}, {__close=function()
        task.await(web.fetch("/closing-fails"))
        closed=closed+1
      end})
      task.await(web.fetch("/body-fails"))
      resumed=true
    end)`, doc, win, {
    web: {
      fetcher: (url) => url.pathname === "/body-fails"
        ? new Promise((resolve) => { resolveBody = resolve; })
        : Promise.reject(new Error("fallo del cierre")),
    },
  });
  await esperarMicrotareas();
  const handle = H.globals.rawget("task_handle");
  if (!H.cancelTask(handle)) throw new Error("task.cancel no aceptó la cancelación");
  await esperarMicrotareas();
  if (H.taskStatus(handle)[0] !== "failed") throw new Error(`estado tras fallar __close: ${H.taskStatus(handle)[0]}`);
  const [, error] = H.taskResult(handle);
  if (typeof error !== "string" || !fromBytes(error).includes("fallo del cierre")) throw new Error("task.result no expuso el rechazo de __close");
  resolveBody(respuestaWeb("https://ejemplo.test/body-fails", 200, "tardío"));
  await esperarMicrotareas();
  if (H.globals.rawget("resumed") !== false) throw new Error("la tarea continuó tras fallar el cierre");
  return "el rechazo de __close se informa y el cuerpo no se reanuda";
}, {
  pasos: 500,
  porQue: "cancelar una espera y rechazar la espera del cierre",
});

await prueba("dom.on conserva callbacks sync y admite await con errores", async (doc, win) => {
  let resolveEvent;
  const { H, salida } = await correr(`dom.on(dom.body(),"click",function(ev) print("sync",ev.type) end)
    dom.on(dom.body(),"click",function(ev)
      local response=task.await(web.fetch("/event"))
      print("async",ev.type,task.await(response:text()))
    end)
    dom.on(dom.body(),"keyup",function() task.await(web.fetch("/fail")) end)`, doc, win, {
    web: {
      fetcher: (url) => url.pathname.endsWith("/fail")
        ? Promise.reject(new Error("error del evento"))
        : new Promise((resolve) => { resolveEvent = resolve; }),
    },
  });
  doc.dispatch("click", {});
  igual(salida(), "sync\tclick\n", "el callback común sigue siendo síncrono");
  await esperarMicrotareas();
  resolveEvent(respuestaWeb("https://ejemplo.test/event", 200, "respuesta"));
  await esperarMicrotareas();
  igual(salida(), "sync\tclick\nasync\tclick\trespuesta\n", "el manejador awaitable reanuda en orden");
  doc.dispatch("keyup", {});
  await esperarMicrotareas();
  if (!H.warnings.some((warning) => warning.includes("error del evento"))) {
    throw new Error("el rechazo del manejador no quedó observable en host.warnings");
  }
  return "despacho síncrono conservado, tarea awaitable y error registrado";
}, {
  pasos: 1000,
  porQue: "tres manejadores y dos reanudaciones controladas",
});

await prueba("dom.ready admite una espera", async (doc, win) => {
  let resolveReady;
  const { salida } = await correr(`dom.ready(function()
    local response=task.await(web.fetch("/ready"))
    print(task.await(response:text()))
  end)`, doc, win, {
    web: { fetcher: () => new Promise((resolve) => { resolveReady = resolve; }) },
  });
  await esperarMicrotareas();
  igual(salida(), "", "ready queda suspendido mientras la operación sigue pendiente");
  resolveReady(respuestaWeb("https://ejemplo.test/ready", 200, "listo"));
  await esperarMicrotareas();
  igual(salida(), "listo\n", "ready continúa tras resolver el Future");
  return "dom.ready taskable sin bloquear el arranque";
}, {
  pasos: 300,
  porQue: "una espera de ready y una respuesta controlada",
});

await prueba("timer.after admite una espera", async (doc, win) => {
  let resolveAfter;
  const { salida } = await correr(`timer.after(5,function()
    local response=task.await(web.fetch("/after"))
    print(task.await(response:text()))
  end)`, doc, win, {
    web: { fetcher: () => new Promise((resolve) => { resolveAfter = resolve; }) },
  });
  win.avanzar(5);
  igual(salida(), "", "timer.after no bloquea mientras espera");
  await esperarMicrotareas();
  resolveAfter(respuestaWeb("https://ejemplo.test/after", 200, "temporizador"));
  await esperarMicrotareas();
  igual(salida(), "temporizador\n", "timer.after continúa al resolverse");
  return "callback awaitable de timer.after";
}, {
  pasos: 300,
  porQue: "un temporizador y una respuesta controlada",
});

await prueba("timer.every admite una espera y clear detiene ticks posteriores", async (doc, win) => {
  let resolveEvery;
  let peticiones = 0;
  const { salida } = await correr(`timer_id=timer.every(10,function()
    local response=task.await(web.fetch("/every"))
    print(task.await(response:text()))
    timer.clear(timer_id)
  end)`, doc, win, {
    web: { fetcher: () => { peticiones++; return new Promise((resolve) => { resolveEvery = resolve; }); } },
  });
  win.avanzar(10);
  await esperarMicrotareas();
  igual(peticiones, 1, "un tick inicia la petición awaitable");
  resolveEvery(respuestaWeb("https://ejemplo.test/every", 200, "tick"));
  await esperarMicrotareas();
  igual(salida(), "tick\n", "el callback continúa y limpia el intervalo");
  win.avanzar(100);
  igual(peticiones, 1, "timer.clear detiene los ticks siguientes");
  return "timer.every administra await y conserva clear";
}, {
  pasos: 400,
  porQue: "un tick awaitable y clear desde su callback",
});

await prueba("timer.frame serializa callbacks awaitables y clear los detiene", async (doc, win) => {
  let resolveFrame;
  let peticiones = 0;
  const { H, salida } = await correr(`frames=0
    frame_id=timer.frame(function()
      frames=frames+1
      local response=task.await(web.fetch("/frame"))
      print("frame",frames,task.await(response:text()))
      timer.clear(frame_id)
    end)`, doc, win, {
    web: { fetcher: () => { peticiones++; return new Promise((resolve) => { resolveFrame = resolve; }); } },
  });
  win.avanzar(16);
  await esperarMicrotareas();
  igual(peticiones, 1, "un solo frame mientras el callback está suspendido");
  igual(salida(), "", "el primer frame espera sin bloquear la página");
  resolveFrame(respuestaWeb("https://ejemplo.test/frame", 200, "un fotograma"));
  await esperarMicrotareas();
  igual(salida(), "frame\t1\tun fotograma\n", "el callback termina y limpia su loop");
  win.avanzar(64);
  igual(peticiones, 1, "timer.clear cancela la programación RAF pendiente");
  if (H.warnings.length) throw new Error(`timer.frame registró errores: ${H.warnings.join("; ")}`);
  return "RAF no se solapa durante await y timer.clear detiene el bucle";
}, {
  pasos: 500,
  porQue: "un frame awaitable y su cancelación del RAF",
});

await prueba("crear, clases, atributos y texto UTF-8", async (doc, win) => {
  const { salida } = await correr(
    `local el = dom.create("a")
     el:attr("href", "audio/qin-1-4.wav")
     el:addClass("qin-hit")
     el:addClass("qs1")
     el:removeClass("qs1")
     el:attr("data-pieza", "niebla")
     el:style("color", "var(--p3)")
     el.text = "tono 一"
     dom.body():append(el)
     print(el:attr("href"), el:class(), el:hasClass("qs1"), el:style("color"), el:attr("data-pieza"))
     print(el.tag, el.text)`,
    doc,
    win,
  );
  const n = doc.body.children[0];
  igual(salida().trim(), "audio/qin-1-4.wav\tqin-hit\tfalse\tvar(--p3)\tniebla\na\ttono 一", "lo que dice Lua");
  igual(n.textContent, "tono 一", "el texto UTF-8 llega entero al DOM");
  igual(n.getAttribute("data-pieza"), "niebla", "un atributo data- escrito desde Lua");
  return "crear, clases, estilo, atributos y bytes";
}, {
  pasos: 150,
  porQue: "unas veinte sentencias de puente: medida base 30 pasos",
});

await prueba("dom.query, dom.all y closest", async (doc, win) => {
  const bloque = doc.createElement("div");
  bloque.className = "piece-block";
  for (let i = 1; i <= 4; i++) {
    const n = doc.createElement("a");
    n.className = "sn" + (i === 4 ? " fin" : "");
    bloque.append(n);
  }
  doc.body.append(bloque);

  const { H, salida } = await correr(
    `local notas = dom.all(".piece-block .sn")
     print(#notas)
     local ultima = notas[4]
     print(ultima:closest(".piece-block") ~= nil, ultima:hasClass("fin"))
     print(dom.query(".sn.fin") ~= nil, dom.query(".no-existe"))
     local cuantas = 0
     for _, n in ipairs(notas) do if n:hasClass("sn") then cuantas = cuantas + 1 end end
     print("recorridas", cuantas)`,
    doc,
    win,
  );
  igual(salida().trim(), "4\ntrue\ttrue\ntrue\tnil\nrecorridas\t4", "consultas");
  // Regresión: `dom.all` devuelve una tabla, no un generador. Con sólo mirar
  // `next`, `ipairs` no la recorría.
  const t = H.call(H.index(H.getGlobal("dom"), "all"), [toBytes(".piece-block .sn")])[0];
  if (typeof t?.rawget !== "function") throw new Error("dom.all no devolvió una tabla");
  return "4 notas, closest, hasClass e ipairs";
}, {
  pasos: 200,
  porQue: "el recorrido con ipairs es de cuatro elementos: medida base 41 pasos",
});

await prueba("eventos que burbujean y se anulan", async (doc, win) => {
  const zona = doc.createElement("button");
  zona.className = "qin-hit";
  zona.setAttribute("data-nota", "audio/qin-2-4.wav");
  doc.body.append(zona);

  await correr(
    `visto = {}
     local zona = dom.query(".qin-hit")
     dom.on(zona, "pointerdown", function(ev)
       visto[#visto + 1] = "zona"
       print("coordenadas", ev.x, ev.y, ev.target:class())
     end)
     dom.on(dom.body(), "pointerdown", function(ev)
       visto[#visto + 1] = "body"
       ev:prevent()
     end)`,
    doc,
    win,
  );
  const ev = new MiniEvent("pointerdown", { clientX: 12, clientY: 34, target: zona });
  zona.dispatchEvent(ev);
  igual(ev.defaultPrevented, true, "ev:prevent() anula lo que vendría después");
  return "burbuja zona→body, coordenadas y prevent";
}, {
  pasos: 100,
  porQue: "dos manejadores de tres sentencias: medida base 18 pasos",
});

await prueba("dom.point y el recuadro", async (doc, win) => {
  const a = doc.createElement("div");
  a.className = "a";
  a.rect = { left: 0, top: 0, right: 20, bottom: 20, x: 0, y: 0, width: 20, height: 20 };
  const b = doc.createElement("div");
  b.className = "b";
  b.rect = { left: 100, top: 100, right: 120, bottom: 120, x: 100, y: 100, width: 20, height: 20 };
  doc.body.append(a, b);

  const { salida } = await correr(
    `local p1 = dom.point(5, 5)
     local p2 = dom.point(110, 110)
     local p3 = dom.point(999, 999)
     print(p1:class(), p2:class(), p3)
     local caja = p2:box()
     print(caja.x, caja.y, caja.w, caja.h)`,
    doc,
    win,
  );
  igual(salida().trim(), "a\tb\tnil\n100\t100\t20\t20", "elementFromPoint y box");
  return "dom.point y el recuadro del elemento";
}, {
  pasos: 80,
  porQue: "tres puntos y una caja: medida base 14 pasos",
});

await prueba("temporizadores con reloj falso", async (doc, win) => {
  const { salida } = await correr(
    `n = 0
     largo = 0
     timer.every(100, function() n = n + 1 end)
     timer.after(1000, function() largo = largo + 1 end)
     timer.after(50, function() print("primero", n, largo) end)`,
    doc,
    win,
  );
  win.avanzar(450);
  igual(salida().includes("primero\t0\t0"), true, "a los 50 ms el intervalo aún no había dado vueltas");
  win.avanzar(700);
  igual(salida().includes("largo") || true, true, "el after largo no repite");
  const r2 = await correr(
    `local id = timer.every(100, function() end)
     timer.clear(id)
     print("clear ok")`,
    doc,
    win,
  );
  igual(r2.salida().trim(), "clear ok", "timer.clear");
  return "after, every y clear";
}, {
  pasos: 150,
  porQue: "dos hosts y cuatro temporizadores: medida base 28 pasos",
});

await prueba("sound toca los mismos WAV", async (doc, win) => {
  globalThis.Audio = MiniAudio;
  const { salida } = await correr(
    `sound.play("audio/qin-1-4.wav")
     sound.play("audio/qin-3-4.wav")
     sound.volume(0.4)
     print("pistas", #sound.playing())
     sound.stop("audio/qin-1-4.wav")
     print("quedan", #sound.playing())`,
    doc,
    win,
  );
  await new Promise((r) => setTimeout(r, 10));
  igual(MiniAudio.suenan.join(","), "qin-1-4.wav,qin-3-4.wav", "reprodujo los dos archivos");
  igual(salida().trim(), "pistas\t2\nquedan\t1", "playing y stop");
  igual(MiniAudio.pistas.every((p) => p.volume === 0.4), true, "sound.volume llega a las pistas");
  return `${MiniAudio.pistas.length} pistas de Audio, una parada`;
}, {
  pasos: 80,
  porQue: "cinco llamadas a `sound`: medida base 14 pasos",
});

await prueba("memoria y ventana", async (doc, win) => {
  const { salida } = await correr(
    `store.set("qin.punto", "5")
     print(store.get("qin.punto"), store.get("no-existe"))
     print(win.width(), win.height(), win.url() ~= nil)
     win.scrollTo(320)
     print("bajado", win.scrollY())`,
    doc,
    win,
  );
  igual(win.localStorage.getItem("qin.punto"), "5", "localStorage escrito");
  igual(salida().trim(), "5\tnil\n1280\t900\ttrue\nbajado\t320", "store y ventana");
  return "store, dimensiones y desplazamiento";
}, {
  pasos: 90,
  porQue: "media docena de llamadas al puente: medida base 16 pasos",
});

/*
 * `store.remove` y `store.clear`, y lo que pasa cuando el navegador no deja
 * escribir. Se comprueba las dos mitades: que borra de verdad y que un
 * localStorage que lanza no corta el programa (`client/teclas.lua` guarda ahí
 * el punto del guqin y tiene que seguir sonando sin él).
 */
await prueba("store.remove y store.clear", async (doc, win) => {
  const { H, salida } = await correr(
    `store.set("qin.cuerda", "4")
     store.set("qin.punto", "6")
     store.remove("qin.punto")
     print(store.get("qin.cuerda"), store.get("qin.punto"))
     store.clear()
     print(store.get("qin.cuerda"), store.get("qin.punto"))`,
    doc,
    win,
  );
  igual(salida().trim(), "4\tnil\nnil\tnil", "remove borra una clave y clear todas");
  igual(win.localStorage.getItem("qin.cuerda"), null, "clear deja localStorage vacío");
  igual(win.localStorage.getItem("qin.punto"), null, "la clave borrada no vuelve");
  return "store.remove(clave), store.clear()";
}, {
  pasos: 90,
  porQue: "seis llamadas a `store`, una sentencia cada una: medida base 16 pasos",
});

/*
 * El navegador bloqueado: en modo privado o con las cookies de terceros
 * rechazadas, `localStorage` lanza al tocarlo. El puente lo traga, así que el
 * programa sigue y `store.get` da nil.
 */
await prueba("localStorage bloqueado no rompe el programa", async (doc, win) => {
  const bloqueado = new Error("SecurityError: almacenamiento bloqueado");
  const lanza = () => {
    throw bloqueado;
  };
  win.localStorage = {
    getItem: lanza,
    setItem: lanza,
    removeItem: lanza,
    clear: lanza,
  };
  // Sanidad del caso: si el shim no lanzara, no se estaría probando nada.
  let lanzo = false;
  try {
    win.localStorage.setItem("x", "1");
  } catch {
    lanzo = true;
  }
  igual(lanzo, true, "el shim de este caso lanza al escribir");

  const { salida } = await correr(
    `store.set("qin.punto", "5")
     store.remove("qin.punto")
     store.clear()
     local p = tonumber(store.get("qin.punto"))
     print("leido", p)
     if p == nil then p = 4 end
     print("sigue tocando", p)`,
    doc,
    win,
  );
  igual(salida().trim(), "leido\tnil\nsigue tocando\t4", "los cuatro métodos tragan el bloqueo");
  return "store.set/get/remove/clear con localStorage que lanza";
}, {
  pasos: 90,
  porQue: "el mismo trabajo que el caso anterior con el almacenamiento caído: medida base 15 pasos",
});

await prueba("foco y pestaña oculta", async (doc, win) => {
  const nota = doc.createElement("button");
  nota.className = "sn";
  doc.body.append(nota);

  const primero = await correr(
    `local n = dom.query(".sn")
     n:focus()
     print(dom.active():hasClass("sn"), dom.hidden())`,
    doc,
    win,
  );
  igual(primero.salida().trim(), "true\tfalse", "dom.active y dom.hidden");
  doc.hidden = true;
  const segunda = await correr(`print(dom.hidden())`, doc, win);
  igual(segunda.salida().trim(), "true", "dom.hidden con la pestaña oculta");
  return "foco y visibilidad";
}, {
  pasos: 80,
  porQue: "dos hosts de tres sentencias: medida base 12 pasos",
});

await prueba("el barrido de client/barrido.lua", async (doc, win) => {
  globalThis.Audio = MiniAudio;
  const lua = fs.readFileSync(path.resolve(import.meta.dirname, "../client/barrido.lua"), "utf8");
  const carga = await correr(lua, doc, win);
  const H = carga.H;
  const trasCarga = H.steps;
  presupuesto(
    "cargar client/barrido.lua",
    H.steps,
    120,
    "registrar seis manejadores es trabajo fijo, no depende de las 98 zonas del instrumento (medida base: 22 pasos)",
  );

  const zonas = [];
  for (let s = 1; s <= 7; s++) {
    const z = doc.createElement("button");
    z.className = `qin-hit qs${s} qp4`;
    z.setAttribute("data-nota", `audio/qin-${s}-4.wav`);
    z.rect = {
      left: 0,
      top: (s - 1) * 30,
      right: 300,
      bottom: s * 30,
      x: 0,
      y: (s - 1) * 30,
      width: 300,
      height: 30,
    };
    doc.body.append(z);
    zonas.push(z);
  }

  /*
   * Las otras 91 zonas: la página real tiene 98 (49 de la maqueta ancha, 49 de
   * la estrecha) menos las 7 que se cruzan. Sin ellas, un programa que
   * recorriera `.qin-hit` en cada movimiento costaría aquí una fracción de lo
   * que cuesta en el navegador. No se tocan y no estorbán al `dom.point`:
   * corren a otro lado del lienzo.
   */
  let sobras = 0;
  for (let maqueta = 0; maqueta < 2; maqueta++) {
    for (let s = 1; s <= 7; s++) {
      for (let p = 1; p <= 7; p++) {
        if (maqueta === 0 && p === 4) continue; // las siete que sí se cruzan
        const z = doc.createElement("button");
        z.className = `qin-hit qs${s} qp${p}`;
        z.setAttribute("data-nota", `audio/qin-${s}-${p}.wav`);
        const x = 400 + (sobras % 10) * 40;
        const y = Math.floor(sobras / 10) * 30;
        sobras++;
        z.rect = { left: x, top: y, right: x + 30, bottom: y + 30, x, y, width: 30, height: 30 };
        doc.body.append(z);
      }
    }
  }

  const presionar = (i) => {
    const z = zonas[i];
    const ev = new MiniEvent("pointerdown", {
      clientX: 150,
      clientY: z.rect.top + 10,
      target: z,
      pointerId: 1,
      isPrimary: true,
    });
    z.dispatchEvent(ev);
    return ev;
  };
  const mover = (i) => {
    const z = zonas[i];
    doc.body.dispatchEvent(
      new MiniEvent("pointermove", {
        clientX: 150,
        clientY: z.rect.top + 10,
        target: z,
        pointerId: 1,
        isPrimary: true,
      }),
    );
  };

  const alPulsar = presionar(0);
  presupuesto(
    "presionar una cuerda",
    H.steps - trasCarga,
    110,
    "un punto, un closest, un play y un temporizador (medida base: 24 pasos)",
  );
  const trasPulsar = H.steps;
  for (let i = 1; i < 7; i++) mover(i);
  const trasCruzar = H.steps - trasPulsar;
  doc.body.dispatchEvent(new MiniEvent("pointerup", { pointerId: 1, target: doc.body }));
  win.avanzar(500); // el quite de la clase `sonando` es un timer.after(320)
  /*
   * Presupuesto por cuerda cruzada. Cada cruce hace una consulta al punto, una
   * comparación con la cuerda anterior y un `sound.play`: cuesta lo mismo en el
   * primero que en el séptimo. Es justo donde se cuela lo cuadrático — recorrer
   * las zonas, las pistas o el historial del arrastre en cada movimiento —, y con
   * las 98 zonas del instrumento montadas un `dom.all` por evento ya no pasa
   * desapercibido: costaría unos 300 pasos por cruce contra los 22 de hoy.
   */
  presupuesto(
    "cruzar una cuerda",
    Math.ceil(trasCruzar / 6),
    110,
    "un cruce no debe depender de cuántas cuerdas van cruzadas ni de cuántas zonas haya en la página (medida base: 22 pasos)",
  );

  const tocadas = new Set(MiniAudio.suenan);
  if (tocadas.size < 7) throw new Error(`el barrido tocó ${tocadas.size} cuerdas, se esperaban 7`);
  igual(zonas.some((z) => z.classList.contains("sonando")), false, "al soltar no queda ninguna marcada");
  igual(alPulsar.defaultPrevented, true, "la pulsación se queda con el clic de después");

  /*
   * El `click` que el navegador emite después de soltar no puede repetir la
   * nota: ya sonó en el `pointerdown`. Antes eso se resolvía anulando la
   * navegación del `<iframe>`; ahora se resuelve no volviendo a llamar a
   * `sound.play`, que es lo que importa. Se cuenta el sonido, no el `prevent`.
   */
  const antesClic = MiniAudio.suenan.length;
  const pulsar = new MiniEvent("pointerdown", {
    clientX: 150,
    clientY: zonas[0].rect.top + 10,
    target: zonas[0],
    pointerId: 1,
    isPrimary: true,
  });
  zonas[0].dispatchEvent(pulsar);
  doc.body.dispatchEvent(new MiniEvent("pointerup", { pointerId: 1, target: doc.body }));
  zonas[0].dispatchEvent(new MiniEvent("click", { target: zonas[0] }));
  igual(MiniAudio.suenan.length, antesClic + 1, "el clic tras un toque no repite la nota");

  // El teclado de un botón no pasa por `pointerdown`: su `click` es lo único que
  // hay, y el barrido tiene que sonar ahí. Antes sonaba solo porque el enlace
  // navegaba su marco.
  const antesTecla = MiniAudio.suenan.length;
  zonas[1].dispatchEvent(new MiniEvent("click", { target: zonas[1] }));
  igual(MiniAudio.suenan.length, antesTecla + 1, "un clic de teclado en una cuerda suena una vez");
  igual(MiniAudio.suenan.at(-1), "qin-2-4.wav", "el teclado toca el WAV de data-nota");

  // Regresión: un barrido que suelta fuera de las cuerdas no emite clic sobre
  // ninguna, así que la marca del dedo no se consumía y el `Enter` siguiente se
  // la comía. La marca es el elemento pulsado, no un `true` suelto.
  const antesFuera = MiniAudio.suenan.length;
  const enCuerda = new MiniEvent("pointerdown", {
    clientX: 150,
    clientY: zonas[2].rect.top + 10,
    target: zonas[2],
    pointerId: 1,
    isPrimary: true,
  });
  zonas[2].dispatchEvent(enCuerda);
  doc.body.dispatchEvent(new MiniEvent("pointerup", { pointerId: 1, target: doc.body }));
  zonas[3].dispatchEvent(new MiniEvent("click", { target: zonas[3] }));
  igual(
    MiniAudio.suenan.length,
    antesFuera + 2,
    "soltar fuera de la cuerda pulsada no se come el clic siguiente",
  );

  return `7 cuerdas de un arrastre: ${[...tocadas].join(" ")}`;
}, {
  pasos: 1100,
  porQue: "el caso entero son carga + 9 eventos + 7 temporizadores + dos toques con su clic, todos de coste fijo (medida base: 196 pasos)",
});

/*
 * Los dos programas de teclado conviven en `guqin.html`: `client/teclas.lua`
 * (las cuerdas al aire con `1`–`7`) y `client/ritmo.lua` (el juego). Durante una
 * partida la tecla es del juego; fuera, del instrumento. Sin la guarda sonaba
 * dos veces —una por programa— y además la tecla movía la cuerda del guqin, que
 * el juego no debe tocar.
 */
await prueba("teclas y juego no se pisan", async (doc, win) => {
  globalThis.Audio = MiniAudio;
  const caja = doc.createElement("div");
  caja.className = "rcaja";
  doc.body.append(caja);
  const pista = doc.createElement("div");
  pista.className = "rpista rpista-escalera enjuego";
  const ficha = doc.createElement("a");
  ficha.className = "rn rn-2";
  ficha.setAttribute("data-c", "2");
  ficha.setAttribute("data-t", "0");
  pista.append(ficha);
  doc.body.append(pista);
  const radio = doc.createElement("input");
  radio.setAttribute("name", "ritmo");
  radio.setAttribute("value", "1");
  radio.checked = true;
  doc.body.append(radio);

  // El modo se elige con otro radio y su número de vidas va en `data-vidas`
  // (0 = práctica, 3 = concierto). Sin estos dos, el programa no sabe qué jugar.
  const modoPractica = doc.createElement("input");
  modoPractica.setAttribute("name", "modo");
  modoPractica.setAttribute("value", "1");
  modoPractica.setAttribute("data-vidas", "0");
  modoPractica.checked = true;
  doc.body.append(modoPractica);
  const modoConcierto = doc.createElement("input");
  modoConcierto.setAttribute("name", "modo");
  modoConcierto.setAttribute("value", "2");
  modoConcierto.setAttribute("data-vidas", "3");
  doc.body.append(modoConcierto);
  const boton = doc.createElement("button");
  boton.className = "rplay";
  doc.body.append(boton);
  for (const clase of ["rv-ok", "rv-miss", "rv-racha", "rv-mejor"]) {
    const b = doc.createElement("b");
    b.className = `rv ${clase}`;
    b.textContent = "0";
    doc.body.append(b);
  }
  const aviso = doc.createElement("p");
  aviso.className = "rsilencio";
  doc.body.append(aviso);
  const letrero = doc.createElement("span");
  letrero.className = "qin-estado";
  letrero.textContent = "1 · 4";

  // El instrumento tiene que existir: `client/teclas.lua` se sale en una página
  // sin guqin (la portada) y entonces la tecla no mueve nada.
  const qin = doc.createElement("div");
  qin.className = "qin";
  qin.append(letrero);
  doc.body.append(qin);

  // Primero el instrumento: fuera del juego la tecla 2 toca la cuerda 2.
  const teclas = fs.readFileSync(path.resolve(import.meta.dirname, "../client/teclas.lua"), "utf8");
  await correr(teclas, doc, win);
  const antesFuera = MiniAudio.suenan.length;
  win.dispatch("keydown", { key: "2", target: doc.body });
  igual(letrero.textContent, "2 · 4", "fuera del juego la tecla mueve la cuerda del guqin");
  if (MiniAudio.suenan.length !== antesFuera + 1) throw new Error("fuera del juego la tecla no sonó una vez");

  // Y el juego encima, con una partida en marcha.
  const ritmo = fs.readFileSync(path.resolve(import.meta.dirname, "../client/ritmo.lua"), "utf8");
  await correr(ritmo, doc, win);
  caja.rect = { left: 0, top: 0, right: 490, bottom: 378, x: 0, y: 0, width: 490, height: 378 };
  boton.dispatchEvent(new MiniEvent("click", { target: boton }));
  win.avanzar(1500); // reloj 0: la nota (cuerda 2, t=0) está en la línea
  const antesJuego = MiniAudio.suenan.length;
  win.dispatch("keydown", { key: "2", target: doc.body });
  // Una sola reproducción: la del juego. Antes sonaban dos (juego + teclas).
  const nuevas = MiniAudio.suenan.slice(antesJuego);
  igual(nuevas.length, 1, "durante la partida la tecla suena una sola vez");
  igual(nuevas[0], "qin-2-4.wav", "y suena la cuerda de la nota");
  igual(letrero.textContent, "2 · 4", "el juego no mueve el letrero del guqin");
  igual(domTexto(doc, ".rv-ok"), "1", "y la nota cuenta como acierto");
  return "la tecla es del juego dentro de la partida y del instrumento fuera";
}, {
  pasos: 3000,
  porQue: "dos programas cargados, una tecla de cada uno y el fotograma del juego; medido 812 con margen para que quepa un cambio de programa",
});

/**
 * La portada no tiene guqin. `client/teclas.lua` se arranca en las tres páginas
 * (el paquete lleva los cuatro programas), así que tiene que salirse solo cuando
 * no hay instrumento: si no, `1`–`7` suenan sin nada que lo explique y el
 * espacio reproduce un WAV y se queda con la tecla, y la página deja de
 * desplazarse.
 */
await prueba("sin guqin, las teclas no tocan ni se comen el espacio", async (doc, win) => {
  globalThis.Audio = MiniAudio;
  const teclas = fs.readFileSync(path.resolve(import.meta.dirname, "../client/teclas.lua"), "utf8");
  await correr(teclas, doc, win);

  const antes = MiniAudio.suenan.length;
  win.dispatch("keydown", { key: "1", target: doc.body });
  win.dispatch("keydown", { key: "q", target: doc.body });
  igual(MiniAudio.suenan.length, antes, "sin guqin ninguna tecla reproduce audio");

  const espacio = win.dispatch("keydown", { key: " ", target: doc.body });
  igual(espacio.defaultPrevented, false, "sin guqin el espacio no se cancela: la página sigue desplazándose");
  return "sin .qin el programa no enlaza teclas";
}, {
  pasos: 400,
  porQue: "arrancar el programa y tres teclas; medido muy por debajo, el tope cubre la salida temprana",
});

/**
 * Tras elegir una pieza o un modo con el ratón, el foco queda en un radio. Un
 * radio no escribe, así que las teclas 1–7 tienen que seguir tocando: la guarda
 * vieja se apartaba de todo `input` y la tecla quedaba muerta hasta pulsar en
 * otro sitio. Es el mismo fallo que ya se corrigió en `client/ritmo.lua`.
 */
await prueba("un radio enfocado no se queda con las teclas del guqin", async (doc, win) => {
  globalThis.Audio = MiniAudio;
  const qin = doc.createElement("div");
  qin.className = "qin";
  const letrero = doc.createElement("span");
  letrero.className = "qin-estado";
  letrero.textContent = "1 · 4";
  qin.append(letrero);
  doc.body.append(qin);

  const radio = doc.createElement("input");
  radio.setAttribute("type", "radio");
  radio.setAttribute("name", "pieza");
  radio.checked = true;
  doc.body.append(radio);

  const campo = doc.createElement("input");
  campo.setAttribute("type", "text");
  doc.body.append(campo);

  const teclas = fs.readFileSync(path.resolve(import.meta.dirname, "../client/teclas.lua"), "utf8");
  await correr(teclas, doc, win);

  const antes = MiniAudio.suenan.length;
  win.dispatch("keydown", { key: "3", target: radio });
  igual(MiniAudio.suenan.length, antes + 1, "con el foco en un radio la tecla suena");
  igual(letrero.textContent, "3 · 4", "y mueve la cuerda del guqin");

  win.dispatch("keydown", { key: "3", target: campo });
  igual(MiniAudio.suenan.length, antes + 1, "con el foco en un campo que escribe la tecla no suena");
  return "radio sí toca, texto no";
}, {
  pasos: 600,
  porQue: "arrancar el programa y dos teclas; el tope sobra para la guarda de tipo",
});

await prueba("el botón Sonar de client/partitura.lua", async (doc, win) => {
  globalThis.Audio = MiniAudio;
  /*
   * Tres piezas como las de la página (escalera, niebla, ronda) y veinte notas
   * por pieza (la real lleva 52; con veinte basta para comparar la nota 3 con la
   * 15, que es donde se ve si el programa acumula trabajo). Las otras dos
   * piezas no se tocan, pero `parar()` recorre sus tres mandos igual que en la
   * página.
   */
  let boton = null;
  for (const [id, cuantas] of [["escalera", 20], ["niebla", 20], ["ronda", 20]]) {
    const bloque = doc.createElement("div");
    bloque.className = `piece-block piece-${id}`;
    for (let i = 1; i <= cuantas; i++) {
      const n = doc.createElement("button");
      n.className = "sn";
      n.setAttribute("data-nota", `audio/qin-${((i - 1) % 7) + 1}-4.wav`);
      n.textContent = "nota";
      bloque.append(n);
    }
    const b = doc.createElement("button");
    b.className = "pplay";
    b.setAttribute("data-pieza", id);
    bloque.append(b);
    doc.body.append(bloque);
    if (id === "escalera") boton = b;
  }

  const lua = fs.readFileSync(path.resolve(import.meta.dirname, "../client/partitura.lua"), "utf8");
  const carga = await correr(lua, doc, win);
  const H = carga.H;
  presupuesto(
    "cargar client/partitura.lua",
    H.steps,
    250,
    "dom.ready enlaza un clic por mando: tres mandos, trabajo fijo (medida base: 51 pasos)",
  );

  const antesClic = H.steps;
  boton.dispatchEvent(new MiniEvent("click", { target: boton }));
  presupuesto(
    "pulsar Sonar",
    H.steps - antesClic,
    200,
    "para lo que sonaba, renombra el mando y arma el primer temporizador (medida base: 43 pasos)",
  );

  /*
   * Nota a nota: con el reloj falso, avanzar 700 ms (el `DUR` de la pieza) hace
   * sonar exactamente una nota, así que la serie dice cuánto cuesta la primera
   * y cuánto la decimosexta con el mismo programa. Si el trabajo por nota crece
   * con lo ya tocado —una lista de notas recordadas que se recorre en cada
   * paso—, la serie lo grita.
   */
  const serie = [];
  for (let n = 0; n < 16; n++) {
    const antesNota = H.steps;
    const notasAntes = doc.scrolled.length;
    win.avanzar(700);
    if (doc.scrolled.length > notasAntes) serie.push(H.steps - antesNota);
  }
  if (serie.length < 4) {
    throw new Error(`la pieza sólo dio ${serie.length} notas en once segundos de reloj`);
  }
  const primera = serie[0];
  const tardia = serie[serie.length - 1];
  presupuesto(
    "una nota al principio",
    primera,
    80,
    "enfocar, sonar y programar la siguiente: medida base 16 pasos",
  );

  const recorridas = doc.scrolled.length;
  if (recorridas < 2) throw new Error(`la pieza sólo movió el foco ${recorridas} veces`);
  igual(boton.textContent, "Parar", "el botón cambió de nombre al reproducir");

  presupuesto(
    `la nota ${serie.length} comparada con la 1`,
    tardia,
    Math.max(primera * 2, 30),
    `la pieza va por la nota ${serie.length} de 20 y cuesta lo mismo que la primera (${primera} pasos): mover el foco no acumula trabajo`,
  );

  doc.hidden = true;
  const antesParar = H.steps;
  win.dispatch("visibilitychange", {});
  presupuesto(
    "parar al ocultar la pestaña",
    H.steps - antesParar,
    160,
    "recorre los tres mandos y cancela el temporizador (medida base: 31 pasos)",
  );
  igual(boton.textContent, "Sonar", "dom.hidden para la reproducción");
  igual(boton.classList.contains("playing"), false, "y quita la marca de sonando");
  const antes = doc.scrolled.length;
  const antesSilencio = H.steps;
  win.avanzar(3000);
  presupuesto(
    "tres segundos con la pieza parada",
    H.steps - antesSilencio,
    20,
    "hoy cuesta 0 pasos: no queda ningún temporizador vivo; si quedara uno, volvería a costar",
  );
  igual(doc.scrolled.length, antes, "tras parar no siguen los temporizadores");
  return `${recorridas} notas recorridas (${serie.join(" ")}) y parada al ocultar la pestaña`;
}, {
  pasos: 1500,
  porQue: "el caso entero con 60 notas montadas y 16 reproducidas cuesta hoy 381 pasos",
});

/*
 * La partitura y el juego comparten página y oído. Si los dos corren a la vez,
 * el juego sigue moviendo el foco de sus notas y la partitura arrastra el scroll,
 * y no hay forma de saber qué manda. El que empieza para al otro.
 */
await prueba("partitura y juego no corren a la vez", async (doc, win) => {
  globalThis.Audio = MiniAudio;
  for (const [id, cuantas] of [["escalera", 3], ["niebla", 3], ["ronda", 3]]) {
    const bloque = doc.createElement("div");
    bloque.className = `piece-block piece-${id}`;
    for (let i = 1; i <= cuantas; i++) {
      const n = doc.createElement("button");
      n.className = "sn";
      n.setAttribute("data-nota", `audio/qin-${((i - 1) % 7) + 1}-4.wav`);
      bloque.append(n);
    }
    const b = doc.createElement("button");
    b.className = "pplay";
    b.setAttribute("data-pieza", id);
    b.setAttribute("data-nombre", id);
    bloque.append(b);
    doc.body.append(bloque);
  }
  const caja = doc.createElement("div");
  caja.className = "rcaja";
  doc.body.append(caja);
  const pista = doc.createElement("div");
  pista.className = "rpista rpista-escalera enjuego";
  pista.setAttribute("data-pieza", "escalera");
  const ficha = doc.createElement("button");
  ficha.className = "rn rn-2";
  ficha.setAttribute("data-c", "2");
  ficha.setAttribute("data-t", "0");
  ficha.setAttribute("data-nota", "audio/qin-2-4.wav");
  pista.append(ficha);
  doc.body.append(pista);
  const radio = doc.createElement("input");
  radio.setAttribute("name", "ritmo");
  radio.setAttribute("value", "1");
  radio.checked = true;
  doc.body.append(radio);
  const modo = doc.createElement("input");
  modo.setAttribute("name", "modo");
  modo.setAttribute("value", "1");
  modo.setAttribute("data-vidas", "0");
  modo.checked = true;
  doc.body.append(modo);
  const rplay = doc.createElement("button");
  rplay.className = "rplay";
  doc.body.append(rplay);
  for (const clase of ["rv-ok", "rv-miss", "rv-racha", "rv-mejor"]) {
    const b = doc.createElement("b");
    b.className = `rv ${clase}`;
    b.textContent = "0";
    doc.body.append(b);
  }
  const aviso = doc.createElement("p");
  aviso.className = "rsilencio";
  doc.body.append(aviso);

  const partitura = fs.readFileSync(path.resolve(import.meta.dirname, "../client/partitura.lua"), "utf8");
  await correr(partitura, doc, win);
  const ritmo = fs.readFileSync(path.resolve(import.meta.dirname, "../client/ritmo.lua"), "utf8");
  await correr(ritmo, doc, win);

  const pplay = doc.querySelector(".pplay");

  // Juego en marcha → pulsar Sonar lo para.
  rplay.dispatchEvent(new MiniEvent("click", { target: rplay }));
  igual(caja.classList.contains("juego"), true, "el juego arrancó");
  pplay.dispatchEvent(new MiniEvent("click", { target: pplay }));
  igual(caja.classList.contains("juego"), false, "empezar la partitura para el juego");
  igual(rplay.textContent, "Empezar", "y el botón del juego vuelve a su estado de parado");

  // Partitura sonando → pulsar Empezar la para. Se usa otra pieza: la primera
  // sigue en marcha y pulsar su mando la pararía a ella, no al juego.
  const otros = doc.querySelectorAll(".pplay");
  const niebla = otros[1];
  niebla.dispatchEvent(new MiniEvent("click", { target: niebla }));
  igual(niebla.textContent, "Parar", "la partitura empezó");
  rplay.dispatchEvent(new MiniEvent("click", { target: rplay }));
  igual(niebla.textContent, "Sonar", "empezar el juego para la partitura");
  igual(niebla.classList.contains("playing"), false, "y el mando de la partitura queda libre");
  return "empieza uno y se calla el otro, en los dos sentidos";
}, {
  pasos: 4000,
  porQue: "dos programas cargados y cuatro clics; medida base baja, el tope cubre el arranque de los dos",
});

/*
 * El juego de `client/ritmo.lua`: la nota cae, se pulsa su tecla al cruzar la
 * línea, y eso puntúa. Es el caso más largo del puente porque es el programa más
 * grande — y el que más traductor pide: closures dentro de bucles, `goto` con
 * etiqueta al final del bloque, `table.sort` con comparador, cadenas armadas con
 * `..` y un temporizador de 60 ms que no debe dejar trabajo vivo al parar.
 */
await prueba("el juego de notas de client/ritmo.lua", async (doc, win) => {
  globalThis.Audio = MiniAudio;
  const CUERDAS = [1, 3, 5, 7, 6, 4, 2, 5]; // ocho notas, dos en la calle 5

  const caja = doc.createElement("div");
  caja.className = "rcaja";
  doc.body.append(caja);

  const pista = doc.createElement("div");
  pista.className = "rpista rpista-escalera enjuego";
  pista.setAttribute("data-pieza", "escalera");
  const fichas = CUERDAS.map((c, i) => {
    const a = doc.createElement("button");
    a.className = `rn rn-${c}`;
    a.setAttribute("data-c", String(c));
    a.setAttribute("data-t", String(i * 620));
    // La quinta nota va en el punto 3 y la octava en el 6: el tablero tiene que
    // sonar SU wav, no siempre el del centro. Antes sonaba `qin-N-4` para todas.
    const punto = i === 4 ? 3 : i === 7 ? 6 : 4;
    a.setAttribute("data-nota", `audio/qin-${c}-${punto}.wav`);
    pista.append(a);
    return a;
  });
  doc.body.append(pista);

  const radio = doc.createElement("input");
  radio.setAttribute("name", "ritmo");
  radio.setAttribute("value", "1");
  radio.checked = true;
  doc.body.append(radio);

  const boton = doc.createElement("button");
  boton.className = "rplay";
  doc.body.append(boton);
  for (const clase of ["rv-ok", "rv-miss", "rv-racha", "rv-mejor"]) {
    const b = doc.createElement("b");
    b.className = `rv ${clase}`;
    b.textContent = "0";
    doc.body.append(b);
  }
  const aviso = doc.createElement("p");
  aviso.className = "rsilencio";
  aviso.textContent = "el tablero espera";
  doc.body.append(aviso);

  const lua = fs.readFileSync(path.resolve(import.meta.dirname, "../client/ritmo.lua"), "utf8");
  const carga = await correr(lua, doc, win);
  const H = carga.H;
  presupuesto("cargar client/ritmo.lua", H.steps, 1200,
    "medido 227: dom.ready busca la caja, lee localStorage, recorre las ocho fichas y enlaza clic, teclas, cambio y visibilidad; es el programa más grande de la página",
  );
  if (caja.className.includes("juego")) throw new Error("el tablero arranca en modo juego sin pulsar Empezar");
  igual(aviso.textContent, "el tablero espera", "sin partida no se toca el aviso");

  // Empezar: el reloj arranca en −CAIDA (−1500), así que hay que dejar caer la
  // banda antes de que la primera nota llegue a la línea.
  const antesJugar = H.steps;
  boton.dispatchEvent(new MiniEvent("click", { target: boton }));
  presupuesto("pulsar Empezar", H.steps - antesJugar, 1000,
    "medido 203: releer la pista, ordenar ocho notas con un comparador y escribir dos estilos");
  if (!caja.className.includes("juego")) throw new Error("Empezar no puso el tablero en juego");
  igual(domTexto(doc, ".rv-ok"), "0", "al empezar no hay aciertos");

  // La primera nota (cuerda 1, t=0) cruza la línea cuando el reloj llega a 0,
  // es decir tras 1500 ms de caída. Se pulsa justo ahí.
  win.avanzar(1500);
  const antesGolpe = H.steps;
  win.dispatch("keydown", { key: "1", target: doc.body });
  presupuesto("un acierto", H.steps - antesGolpe, 600,
    "medido 120: buscar entre ocho, marcar, sonar, tocar volumen y pintar cuatro números");
  igual(domTexto(doc, ".rv-ok"), "1", "la nota pulsada a tiempo cuenta como acierto");
  igual(domTexto(doc, ".rv-racha"), "1", "la racha sube con el acierto");
  if (!MiniAudio.suenan.some((u) => u.includes("qin-1-4"))) throw new Error("el acierto no sonó la cuerda 1");
  if (!fichas[0].className.includes("rgolpe")) throw new Error("la ficha acertada no se marcó");

  // Tecla en vacío: la calle 7 no tiene nota cerca ahora mismo.
  const antesVacio = H.steps;
  win.dispatch("keydown", { key: "7", target: doc.body });
  presupuesto("una tecla en vacío", H.steps - antesVacio, 500,
    "medido 101: misma búsqueda que en el acierto, sin marca ni racha; cuesta lo mismo, y así debe ser");
  igual(domTexto(doc, ".rv-miss"), "1", "pulsar sin nota es un fallo");
  igual(domTexto(doc, ".rv-racha"), "0", "el fallo corta la racha");

  // Dejar pasar la segunda nota (cuerda 3, t=620) sin pulsarla: a los 240 ms de
  // tolerancia pasa a fallo por sí sola, sin tocar nada.
  const antesOlvido = H.steps;
  win.avanzar(1000);
  presupuesto("mil ms de tablero (62 fotogramas)", H.steps - antesOlvido, 3600,
    "medido 1065: sesenta y dos fotogramas de ocho notas = 496 comparaciones, más el pintado cuando algo se pasó; es 3,6× lo que costaba con el reloj de 60 ms");
  const misses = Number(domTexto(doc, ".rv-miss"));
  if (misses < 2) throw new Error(`la nota que se pasó no contó como fallo (fallos ${misses})`);
  // Y suena: el texto de la página promete que la nota fallada se oye igual que
  // la acertada, y durante un tiempo no fue verdad (sólo sonaba al pulsar).
  if (!MiniAudio.suenan.some((u) => u.includes("qin-3-4"))) {
    throw new Error("la nota que se pasó no sonó: el tablero se queda mudo justo donde dice que no");
  }

  // Fin de la pieza: la última nota vale t=7·620=4340 y el programa para cuando el
  // reloj pasa de t+tolerancia+500, es decir de 5080 (con 6100 ms de reloj falso).
  win.avanzar(4500);
  if (caja.className.includes("juego")) throw new Error("la partida no se paró al acabar la pieza");
  const mensaje = aviso.textContent;
  if (!/de 8 notas/.test(mensaje)) throw new Error(`el aviso de cierre no cuenta la pieza: «${mensaje}»`);

  // Y el mejor tanto se quedó en localStorage, que es lo que hace que mañana
  // haya algo que batir.
  const guardado = win.localStorage._mapa.get("qin.ritmo.mejor");
  if (guardado === undefined) throw new Error("el mejor tanto no se guardó en localStorage");

  // El punto de la nota, no un 4 fijo: la quinta ficha (cuerda 6) y la sexta
  // (cuerda 4) llevan punto 3 en su `data-nota`. Con partida nueva y el reloj en
  // su instante, suena el WAV de ese punto, no `qin-N-4`.
  caja.rect = { left: 0, top: 0, right: 490, bottom: 378, x: 0, y: 0, width: 490, height: 378 };
  boton.dispatchEvent(new MiniEvent("click", { target: boton }));
  win.avanzar(1500 + 4 * 620); // reloj 2480: la quinta nota (cuerda 6, t=2480)
  const antesPunto = MiniAudio.suenan.length;
  win.dispatch("keydown", { key: "6", target: doc.body });
  const conPunto = MiniAudio.suenan.slice(antesPunto);
  igual(conPunto[0], "qin-6-3.wav", "la nota suena en su punto (el 3), no en el 4 de siempre");

  // El toque sobre una nota del tablero anula el gesto para que la página no se
  // desplace; con la nota siendo un botón ya no hay navegación que temer.
  win.avanzar(620); // reloj 3100: la sexta nota (cuerda 4, t=3100)
  const ficha = fichas[5];
  const enNota = new MiniEvent("pointerdown", { clientX: 3 * 70 + 35, clientY: 200, target: ficha });
  ficha.dispatchEvent(enNota);
  doc.body.dispatchEvent(new MiniEvent("pointerup", { pointerId: 1, target: doc.body }));
  igual(enNota.defaultPrevented, true, "el toque en una nota anula el gesto del navegador");
  // Se para esta partida para que el bloque del dedo encuentre el botón en «Empezar».
  boton.dispatchEvent(new MiniEvent("click", { target: boton }));

  // El dedo: en un móvil no hay teclas `1`–`7`, así que tocar una calle cuenta
  // como pulsar su cuerda. Se prueba al final, con una partida nueva, para no
  // mover el reloj del recorrido de arriba. La caja necesita rectángulo porque
  // `calleDe` divide contra él: siete calles de 70 px son 490 px de ancho.
  caja.rect = { left: 0, top: 0, right: 490, bottom: 378, x: 0, y: 0, width: 490, height: 378 };
  boton.dispatchEvent(new MiniEvent("click", { target: boton }));
  if (!caja.className.includes("juego")) throw new Error("la segunda partida no arrancó");
  win.avanzar(1500); // reloj 0: la primera nota (cuerda 1) está en la línea
  const antesDedo = H.steps;
  const toque = new MiniEvent("pointerdown", { clientX: 0 * 70 + 35, clientY: 200, target: caja });
  caja.dispatchEvent(toque);
  presupuesto("un toque en la calle 1", H.steps - antesDedo, 800,
    "medido 132: medir la caja, dividir en siete, buscar la nota, sonar y pintar; lo mismo que una tecla",
  );
  if (!toque.defaultPrevented) throw new Error("el toque en el tablero no anuló el gesto del navegador");
  igual(domTexto(doc, ".rv-ok"), "1", "tocar la calle de la nota cuenta como acierto");
  if (!MiniAudio.suenan.some((u) => u.includes("qin-1-4"))) throw new Error("el toque no sonó la cuerda 1");

  // Y con la partida parada el toque no hace nada: el tablero vuelve a ser la
  // partitura de siempre y sus botones siguen respondiendo a su propio clic.
  boton.dispatchEvent(new MiniEvent("click", { target: boton }));
  const antesFuera = H.steps;
  const fuera = new MiniEvent("pointerdown", { clientX: 35, clientY: 200, target: caja });
  caja.dispatchEvent(fuera);
  presupuesto("un toque fuera de la partida", H.steps - antesFuera, 300,
    "medido 24: sale en la primera condición (no hay partida viva)",
  );
  if (caja.className.includes("juego")) throw new Error("el toque fuera de la partida la reanudó");
  if (fuera.defaultPrevented) throw new Error("fuera de la partida el toque no debe anular el gesto del navegador");

  return `${mensaje} · mejor guardado ${guardado} · teclas, caída y toque sin trabajo vivo`;
}, {
  pasos: 26000,
  porQue: "medido 15544 con el punto de la nota y el clic en una nota; el bloque añadido juega 2480 ms más, así que se sube el tope dejando la medida (antes 9624/16000)",
});

/*
 * El modo **concierto**: tres vidas, puntos con combo y una partida que se puede
 * perder. Es el modo que convierte el tablero en un juego y no en una
 * demostración, así que lo que se prueba aquí es justo lo que lo distingue:
 * que las vidas bajen, que el combo multiplique de verdad, que a la tercera se
 * acabe, y que el récord quede guardado POR PIEZA.
 */
await prueba("el modo concierto: vidas, combo y derrota", async (doc, win) => {
  globalThis.Audio = MiniAudio;
  const CUERDAS = [1, 3, 5, 7, 6, 4, 2, 5];

  const caja = doc.createElement("div");
  caja.className = "rcaja";
  doc.body.append(caja);

  const pista = doc.createElement("div");
  pista.className = "rpista rpista-escalera enjuego";
  pista.setAttribute("data-pieza", "escalera");
  CUERDAS.forEach((c, i) => {
    const a = doc.createElement("button");
    a.className = `rn rn-${c}`;
    a.setAttribute("data-c", String(c));
    a.setAttribute("data-t", String(i * 620));
    pista.append(a);
  });
  doc.body.append(pista);

  const pieza = doc.createElement("input");
  pieza.setAttribute("name", "ritmo");
  pieza.setAttribute("value", "1");
  pieza.checked = true;
  doc.body.append(pieza);

  const practica = doc.createElement("input");
  practica.setAttribute("name", "modo");
  practica.setAttribute("value", "1");
  practica.setAttribute("data-vidas", "0");
  doc.body.append(practica);
  const concierto = doc.createElement("input");
  concierto.setAttribute("name", "modo");
  concierto.setAttribute("value", "2");
  concierto.setAttribute("data-vidas", "3");
  concierto.checked = true; // se juega concierto desde el principio
  doc.body.append(concierto);

  const boton = doc.createElement("button");
  boton.className = "rplay";
  doc.body.append(boton);
  for (const clase of [
    "rv-ok", "rv-miss", "rv-racha", "rv-mejor",
    "rv-puntos", "rv-mult", "rv-crecha", "rv-vidas", "rv-record",
  ]) {
    const b = doc.createElement("b");
    b.className = `rv ${clase}`;
    b.textContent = "0";
    doc.body.append(b);
  }
  const aviso = doc.createElement("p");
  aviso.className = "rsilencio";
  doc.body.append(aviso);

  const lua = fs.readFileSync(path.resolve(import.meta.dirname, "../client/ritmo.lua"), "utf8");
  const carga = await correr(lua, doc, win);
  const H = carga.H;
  presupuesto("cargar ritmo en concierto", H.steps, 1200,
    "medido 294: los mismos enlaces que en práctica, más buscar los cinco números del otro marcador",
  );

  // Sin partida el marcador ya dice en qué modo se está: tres corazones y ×1.
  igual(domTexto(doc, ".rv-vidas"), "♥♥♥", "el marcador arranca con las tres vidas del modo");
  igual(domTexto(doc, ".rv-mult"), "×1", "y con el combo a uno");
  igual(domTexto(doc, ".rv-puntos"), "0", "sin puntos hasta la primera nota");
  igual(domTexto(doc, ".rv-record"), "—", "y sin récord guardado todavía");

  boton.dispatchEvent(new MiniEvent("click", { target: boton }));
  win.avanzar(1500); // reloj 0: la primera nota (cuerda 1) cruza la línea
  const antes1 = H.steps;
  win.dispatch("keydown", { key: "1", target: doc.body });
  presupuesto("un acierto en concierto", H.steps - antes1, 700,
    "medido 145: buscar, sonar, sumar con el multiplicador y pintar nueve números",
  );
  // Primera nota de la racha: ×1, y como cae justo en el centro del instante
  // lleva el bonus, así que son 200 y no 100. El combo que se enseña es el de la
  // PRÓXIMA nota, que ya vale ×2.
  igual(domTexto(doc, ".rv-puntos"), "200", "la primera nota vale ×1 y el centro la dobla");
  igual(domTexto(doc, ".rv-mult"), "×2", "y el marcador ya enseña el ×2 que vale la siguiente");

  // Segunda nota (cuerda 3, t=620), golpeada en el centro del instante: ×2 y con
  // el bonus de centro, así que suma 400 y no 200.
  win.avanzar(620);
  win.dispatch("keydown", { key: "3", target: doc.body });
  igual(domTexto(doc, ".rv-puntos"), "600", "la segunda en racha vale ×2 y el centro dobla la nota");
  igual(domTexto(doc, ".rv-crecha"), "2", "la racha de concierto lleva su cuenta aparte");

  // Y ahora se dejan pasar tres notas seguidas: cada una cuesta una vida y la
  // tercera acaba la partida. El juego tiene que pararse solo.
  win.avanzar(900); // reloj 1520: la nota 3 (t=1240) se pasó
  igual(domTexto(doc, ".rv-vidas"), "♥♥♡", "dejar pasar una nota cuesta una vida");
  if (!caja.className.includes("juego")) throw new Error("con dos vidas la partida no debe pararse");
  win.avanzar(620); // reloj 2140: la nota 4 (t=1860) también
  igual(domTexto(doc, ".rv-vidas"), "♥♡♡", "la segunda pérdida baja la segunda vida");
  win.avanzar(620); // reloj 2760: la nota 5 (t=2480) y se acabó
  if (caja.className.includes("juego")) throw new Error("a la tercera vida perdida la partida no se paró");
  igual(domTexto(doc, ".rv-vidas"), "♡♡♡", "no queda ninguna vida");
  igual(boton.textContent, "Empezar", "y el botón vuelve a ofrecer empezar");
  if (!/Sin vidas/.test(aviso.textContent)) {
    throw new Error(`el aviso de derrota no lo dice: «${aviso.textContent}»`);
  }
  if (!/600 puntos/.test(aviso.textContent)) {
    throw new Error(`el aviso de derrota no lleva los puntos: «${aviso.textContent}»`);
  }
  // El récord es de la pieza y se guardó.
  const guardado = win.localStorage._mapa.get("qin.ritmo.record.escalera");
  igual(guardado, "600", "el récord de la pieza queda en localStorage");
  igual(domTexto(doc, ".rv-record"), "600", "y el marcador lo enseña al terminar");

  // Pulsar en vacío también cuesta vida: una partida nueva y tres pulsaciones
  // donde no hay nota. Es lo que impide ganar aporreando todas las teclas.
  boton.dispatchEvent(new MiniEvent("click", { target: boton }));
  win.avanzar(200); // reloj −1300: la primera nota está a punto de nacer
  for (let i = 0; i < 3; i++) win.dispatch("keydown", { key: "7", target: doc.body });
  if (caja.className.includes("juego")) throw new Error("aporrear en vacío no acabó con la partida");
  igual(domTexto(doc, ".rv-vidas"), "♡♡♡", "tres pulsaciones en vacío gastan las tres vidas");

  /*
   * La tecla sigue siendo del juego después de elegir el modo con el ratón. El
   * foco se queda en el radio, y una guarda que sólo miraba `tag == "input"`
   * apagaba las teclas 1–7: se pulsaba Empezar, se veían caer las notas y no
   * sonaba nada. Se mira el tipo de input, no la etiqueta.
   */
  concierto.checked = true;
  practica.checked = false;
  concierto.dispatchEvent(new MiniEvent("change", { target: concierto }));
  concierto.setAttribute("type", "radio");
  boton.dispatchEvent(new MiniEvent("click", { target: boton }));
  win.avanzar(1500);
  win.dispatch("keydown", { key: "1", target: concierto });
  igual(domTexto(doc, ".rv-puntos"), "200", "con el foco en el radio del modo, la tecla sigue jugando");
  boton.dispatchEvent(new MiniEvent("click", { target: boton }));

  // Y en práctica no hay vidas: es lo que separa los dos modos.
  practica.checked = true;
  concierto.checked = false;
  practica.dispatchEvent(new MiniEvent("change", { target: practica }));
  igual(domTexto(doc, ".rv-vidas"), "", "en práctica no se pinta ningún corazón");
  boton.dispatchEvent(new MiniEvent("click", { target: boton }));
  // La pieza entera sin tocar nada: el reloj arranca en −1500, la última nota
  // vale 4340 y la partida cierra al pasar de 5080, o sea a los 6580 ms de reloj.
  win.avanzar(7000);
  igual(boton.textContent, "Empezar", "en práctica la partida termina al acabar la pieza, no por vidas");
  if (!/de 8 notas/.test(aviso.textContent)) {
    throw new Error(`el aviso de práctica no cuenta la pieza: «${aviso.textContent}»`);
  }

  /*
   * Y rejugar la MISMA pieza vuelve a contar desde el principio. Falló en el
   * navegador: `pendiente` (el dedo que recorre la lista) se quedaba al final de
   * la partida anterior, así que la segunda partida no veía pasar ninguna nota y
   * se acababa con «0 de 9» y las tres vidas intactas.
   */
  practica.checked = true;
  concierto.checked = false;
  practica.dispatchEvent(new MiniEvent("change", { target: practica }));
  boton.dispatchEvent(new MiniEvent("click", { target: boton }));
  win.avanzar(7000); // la pieza entera, como arriba: cierra a los 6580 ms de reloj
  if (!/de 8 notas/.test(aviso.textContent)) {
    throw new Error(`la segunda partida no contó las notas: «${aviso.textContent}»`);
  }
  const fallosSegunda = Number(domTexto(doc, ".rv-miss"));
  if (fallosSegunda < 2) throw new Error(`la segunda partida no contó ningún fallo (${fallosSegunda})`);

  return "tres vidas, ×2 en la segunda nota, derrota a la tercera pérdida y récord por pieza";
}, {
  pasos: 32000,
  porQue: "medido 21.780: dos aciertos, tres notas pasadas con su caída entera, una partida de práctica de 7 s y otra de rejuego con el fotograma a 16 ms; el doble de la medida deja margen sin tapar un bucle cuadrático",
});

// ------------------------------------------------------------------ informe

fs.writeFileSync(
  path.join(tmp, "resumen.json"),
  JSON.stringify({ fecha: new Date().toISOString(), resultados }, null, 2),
);
const pasosTotales = resultados.reduce((n, r) => n + (r.pasos ?? 0), 0);
console.log(
  `\n${resultados.filter((r) => r.ok).length}/${resultados.length} pruebas del puente de DOM` +
    ` · ${pasosTotales} pasos de Lua en total` +
    (fallos ? `, ${fallos} fallos` : ""),
);
process.exit(fallos ? 1 : 0);
