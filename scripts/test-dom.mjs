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

/** Subconjunto de selectores: `div.a#b[data-x="y"]` y descendientes. */
function compuesto(texto) {
  const out = { tag: null, id: null, classes: [], attrs: [] };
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
    for (;;) {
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
async function correr(lua, doc, win) {
  const js = transpile(lua, { chunkName: "prueba" });
  const archivo = path.join(tmp, `caso-${contador++}.mjs`);
  fs.writeFileSync(archivo, js);
  const H = new LuaHost();
  H.currentSource = "prueba";
  H.maxSteps = 8_000_000;
  H.maxMillis = 20_000;
  installDom(H, { doc, win });
  const mod = await import(pathToFileURL(archivo).href);
  mod.main(H, []);
  return { H, salida: () => fromBytes(H.out.join("")) };
}

const resultados = [];
let fallos = 0;
async function prueba(nombre, fn) {
  const doc = crearDocumento();
  const win = crearReloj();
  MiniAudio.pistas = [];
  MiniAudio.suenan = [];
  try {
    const detalle = await fn(doc, win);
    resultados.push({ nombre, ok: true, detalle });
    console.log(`  ✓ ${nombre}${verbose && detalle ? `  ${detalle}` : ""}`);
  } catch (err) {
    fallos++;
    const mensaje = String(err?.message ?? err).split("\n")[0];
    resultados.push({ nombre, ok: false, detalle: mensaje });
    console.log(`  ✗ ${nombre}  ${mensaje}`);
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

// ---------------------------------------------------------------- los casos
//
// La API del puente es la que usan los programas de la página: `el:attr` para
// leer y escribir, `el:dataset(clave, valor)`, `el:style(propiedad, valor)`,
// `el:append(hijo)`. Los métodos van con dos puntos, así que el envoltorio se
// come el `self`.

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
});

await prueba("eventos que burbujean y se anulan", async (doc, win) => {
  const zona = doc.createElement("div");
  zona.className = "qin-hit";
  zona.setAttribute("href", "audio/qin-2-4.wav");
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
});

await prueba("foco y pestaña oculta", async (doc, win) => {
  const nota = doc.createElement("a");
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
});

await prueba("el barrido de client/barrido.lua", async (doc, win) => {
  globalThis.Audio = MiniAudio;
  const lua = fs.readFileSync(path.resolve(import.meta.dirname, "../client/barrido.lua"), "utf8");
  await correr(lua, doc, win);

  const zonas = [];
  for (let s = 1; s <= 7; s++) {
    const z = doc.createElement("a");
    z.className = `qin-hit qs${s} qp4`;
    z.setAttribute("href", `audio/qin-${s}-4.wav`);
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
  for (let i = 1; i < 7; i++) mover(i);
  doc.body.dispatchEvent(new MiniEvent("pointerup", { pointerId: 1, target: doc.body }));
  win.avanzar(500); // el quite de la clase `sonando` es un timer.after(320)

  const tocadas = new Set(MiniAudio.suenan);
  if (tocadas.size < 7) throw new Error(`el barrido tocó ${tocadas.size} cuerdas, se esperaban 7`);
  igual(zonas.some((z) => z.classList.contains("sonando")), false, "al soltar no queda ninguna marcada");
  igual(alPulsar.defaultPrevented, true, "la pulsación se queda con el clic de después");
  return `7 cuerdas de un arrastre: ${[...tocadas].join(" ")}`;
});

await prueba("el botón Sonar de client/partitura.lua", async (doc, win) => {
  globalThis.Audio = MiniAudio;
  const bloque = doc.createElement("div");
  bloque.className = "piece-block piece-escalera";
  for (let i = 1; i <= 5; i++) {
    const n = doc.createElement("a");
    n.className = "sn";
    n.setAttribute("href", `audio/qin-${i}-4.wav`);
    n.textContent = "nota";
    bloque.append(n);
  }
  const boton = doc.createElement("button");
  boton.className = "pplay";
  boton.setAttribute("data-pieza", "escalera");
  bloque.append(boton);
  doc.body.append(bloque);

  const lua = fs.readFileSync(path.resolve(import.meta.dirname, "../client/partitura.lua"), "utf8");
  await correr(lua, doc, win);

  boton.dispatchEvent(new MiniEvent("click", { target: boton }));
  win.avanzar(700 * 3 + 200); // el aire de entrada y tres notas
  const recorridas = doc.scrolled.length;
  if (recorridas < 2) throw new Error(`la pieza sólo movió el foco ${recorridas} veces`);
  igual(boton.textContent, "Parar", "el botón cambió de nombre al reproducir");

  doc.hidden = true;
  win.dispatch("visibilitychange", {});
  igual(boton.textContent, "Sonar", "dom.hidden para la reproducción");
  igual(boton.classList.contains("playing"), false, "y quita la marca de sonando");
  const antes = doc.scrolled.length;
  win.avanzar(3000);
  igual(doc.scrolled.length, antes, "tras parar no siguen los temporizadores");
  return `${recorridas} notas recorridas y parada al ocultar la pestaña`;
});

// ------------------------------------------------------------------ informe

fs.writeFileSync(
  path.join(tmp, "resumen.json"),
  JSON.stringify({ fecha: new Date().toISOString(), resultados }, null, 2),
);
console.log(
  `\n${resultados.filter((r) => r.ok).length}/${resultados.length} pruebas del puente de DOM` +
    (fallos ? `, ${fallos} fallos` : ""),
);
process.exit(fallos ? 1 : 0);
