/**
 * Puente de DOM para Lua en el navegador.
 *
 * Instala en un `LuaHost` las tablas `dom`, `timer`, `sound`, `store` y `win`.
 * Está pensado para los programas Lua **traducidos a JavaScript** (emit.ts):
 * cada elemento es una tabla Lua cuya metatabla lee y escribe propiedades del
 * elemento real, y los eventos llegan como tablas Lua.
 *
 * Las cadenas de Lua son cadenas de bytes (lexer.ts): lo que entra al DOM pasa
 * por `fromBytes` y lo que sale por `toBytes`, así que el programa Lua no tiene
 * que saber en qué idioma está el navegador.
 */

import { LuaError, fromBytes, toBytes } from "./lexer.js?v=75ecaf6b5b";
                                            
                                                                      
import { LuaTable as Table } from "./luaValues.js?v=75ecaf6b5b";

/** Tabla Lua que envuelve un elemento: lleva el nodo en `_el`. */
                                         
                
 

/** Propiedades legibles/escribibles del elemento por nombre. */
const READ                                            = {
  tag: (el) => toBytes(el.tagName.toLowerCase()),
  id: (el) => toBytes(el.id),
  className: (el) => toBytes(el.className),
  text: (el) => toBytes(el.textContent ?? ""),
  textContent: (el) => toBytes(el.textContent ?? ""),
  html: (el) => toBytes((el               ).innerHTML ?? ""),
  value: (el) => toBytes((el                    ).value ?? ""),
  visible: (el) => !(el               ).hidden && el.clientWidth > 0,
  width: (el) => BigInt(Math.round(el.getBoundingClientRect().width)),
  height: (el) => BigInt(Math.round(el.getBoundingClientRect().height)),
  top: (el) => BigInt(Math.round(el.getBoundingClientRect().top)),
  left: (el) => BigInt(Math.round(el.getBoundingClientRect().left)),
};

const WRITE                                                     = {
  id: (el, v) => (el.id = asString(v)),
  className: (el, v) => (el.className = asString(v)),
  class: (el, v) => (el.className = asString(v)),
  text: (el, v) => (el.textContent = asString(v)),
  textContent: (el, v) => (el.textContent = asString(v)),
  html: (el, v) => ((el               ).innerHTML = asString(v)),
  value: (el, v) => ((el                    ).value = asString(v)),
  hidden: (el, v) => ((el               ).hidden = v !== null && v !== false),
};

function asString(v          )         {
  if (v === null || v === false) return "";
  if (typeof v === "string") return fromBytes(v);
  return String(v);
}

const EVENT_READ                                          = {
  type: (ev) => toBytes(ev.type),
  key: (ev) => toBytes((ev                 ).key ?? ""),
  code: (ev) => toBytes((ev                 ).code ?? ""),
  button: (ev) => BigInt((ev              ).button ?? 0),
  x: (ev) => BigInt(Math.round((ev              ).clientX ?? 0)),
  y: (ev) => BigInt(Math.round((ev              ).clientY ?? 0)),
  deltaY: (ev) => BigInt(Math.round((ev              ).deltaY ?? 0)),
  pointerId: (ev) => BigInt((ev                ).pointerId ?? -1),
  isPrimary: (ev) => (ev                ).isPrimary ?? true,
  defaultPrevented: (ev) => ev.defaultPrevented,
};

                             
                 
                                   
 

                                                

export function installDom(H         , options             = {}) {
  const doc = options.doc ?? (globalThis                                      ).document;
  const win = options.win ?? (globalThis                                         );
  if (!doc) throw new LuaError("no hay documento donde instalar el puente de DOM");

  const evCache = new WeakMap                 ();
  const elCache = new WeakMap                       ();

  function wrap(el         )               {
    const found = elCache.get(el);
    if (found) return found;
    const t = H.newTable()                ;
    t._el = el;
    elCache.set(el, t);
    const meta = H.newTable();
    H.setNative(meta, "__index", (args) => [readProp(el, args[1])]);
    H.setNative(meta, "__newindex", (args) => (writeProp(el, args[1], args[2]), []));
    meta.rawset("__name", toBytes("elemento"));
    t.meta = meta;
    return t;
  }

  function wrapEvent(ev       )           {
    const found = evCache.get(ev);
    if (found) return found;
    const t = H.newTable();
    evCache.set(ev, t);
    const meta = H.newTable();
    H.setNative(meta, "__index", (args) => {
      const key = args[1];
      if (typeof key !== "string") return [null];
      if (key === "target") return [ev.target instanceof Element ? wrap(ev.target) : null];
      if (key === "currentTarget") return [ev.currentTarget instanceof Element ? wrap(ev.currentTarget) : null];
      const read = EVENT_READ[key];
      if (read) return [read(ev)];
      if (key === "prevent") return [H.fn("preventDefault", () => (ev.preventDefault(), []))];
      if (key === "stop") return [H.fn("stopPropagation", () => (ev.stopPropagation(), []))];
      if (key === "stopAll") {
        return [H.fn("stopAll", () => (ev.preventDefault(), ev.stopPropagation(), []))];
      }
      return [null];
    });
    meta.rawset("__name", toBytes("evento"));
    t.meta = meta;
    return t;
  }

  /** Métodos que cada elemento envuelto responde con `el:nombre(...)`. */
  function methods(el         )                          {
    return {
      get: (a) => [readProp(el, a[0])],
      set: (a) => (writeProp(el, a[0], a[1]), []),
      attr: (a) => {
        const name = asString(a[0]);
        if (a.length < 2) {
          const v = el.getAttribute(name);
          return [v === null ? null : toBytes(v)];
        }
        if (a[1] === null || a[1] === false) el.removeAttribute(name);
        else el.setAttribute(name, asString(a[1]));
        return [];
      },
      dataset: (a) => {
        const d = (el               ).dataset                ;
        const key = asString(a[0]);
        if (a.length < 2) {
          const v = d[key];
          return [v === undefined ? null : toBytes(v)];
        }
        d[key] = asString(a[1]);
        return [];
      },
      hasClass: (a) => [el.classList.contains(asString(a[0]))],
      addClass: (a) => (el.classList.add(asString(a[0])), []),
      removeClass: (a) => (el.classList.remove(asString(a[0])), []),
      toggleClass: (a) => (el.classList.toggle(asString(a[0])), []),
      class: (a) =>
        a.length < 2 ? [toBytes(el.className)] : (el.classList.toggle(asString(a[0]), H.truthy(a[1])), []),
      style: (a) => {
        const s = (el               ).style;
        const prop = asString(a[0]);
        if (a.length < 2) return [toBytes(s.getPropertyValue(prop) || s[prop         ] || "")];
        if (a[1] === null || a[1] === false) s.removeProperty(prop);
        else s.setProperty(prop, asString(a[1]));
        return [];
      },
      query: (a) => {
        const found = el.querySelector(asString(a[0]));
        return [found ? wrap(found) : null];
      },
      all: (a) => [listOf(el.querySelectorAll(asString(a[0])))],
      children: () => [listOf(el.children)],
      parent: () => [el.parentElement ? wrap(el.parentElement) : null],
      append: (a) => {
        const child = nodeOf(a[0]);
        if (child) el.appendChild(child);
        return [];
      },
      before: (a) => {
        const child = nodeOf(a[0]);
        if (child) el.parentNode?.insertBefore(child, el);
        return [];
      },
      remove: () => (el.parentNode?.removeChild(el), []),
      clear: () => ((el               ).innerHTML = "", []),
      focus: () => ((el               ).focus?.(), []),
      blur: () => ((el               ).blur?.(), []),
      click: () => ((el               ).click?.(), []),
      scroll: () => (el.scrollIntoView({ block: "nearest", inline: "nearest" }), []),
      matches: (a) => [el.matches(asString(a[0]))],
      closest: (a) => {
        const found = el.closest(asString(a[0]));
        return [found ? wrap(found) : null];
      },
      box: () => {
        const r = el.getBoundingClientRect();
        return [
          H.tableFrom({
            x: BigInt(Math.round(r.x)),
            y: BigInt(Math.round(r.y)),
            w: BigInt(Math.round(r.width)),
            h: BigInt(Math.round(r.height)),
          }),
        ];
      },
      on: (a) => [addListener(el, asString(a[0]), a[1], H.truthy(a[2]))],
      off: (a) => (removeListener(a[0]), []),
    };
  }

  function listOf(nodes                                      )           {
    const t = H.newTable();
    let i = 1;
    for (const node of Array.from(nodes)) {
      if (node instanceof Element) t.rawset(BigInt(i++), wrap(node));
    }
    return t;
  }

  function nodeOf(v          )                 {
    return v instanceof Table ? ((v                )._el ?? null) : null;
  }

  function readProp(el         , key          )           {
    if (typeof key !== "string") return null;
    const name = fromBytes(key);
    const m = methods(el);
    if (Object.prototype.hasOwnProperty.call(m, name)) {
      const fn = m[name]           ;
      // Se documentan con dos puntos (`el:attr("href")`), así que el primer
      // argumento que llega es `self` y se descarta antes del uso.
      return H.fn(`elemento:${name}`, (args) => fn(args.slice(1)))                          ;
    }
    const read = READ[name];
    if (read) return read(el);
    const attr = el.getAttribute(name);
    return attr === null ? null : toBytes(attr);
  }

  function writeProp(el         , key          , value          )       {
    if (typeof key !== "string") throw new LuaError("el nombre de la propiedad debe ser una cadena");
    const name = fromBytes(key);
    const write = WRITE[name];
    if (write) return write(el, value);
    if (value === null || value === false) el.removeAttribute(name);
    else el.setAttribute(name, asString(value));
  }

  // ------------------------------------------------------------ eventos

  let handlerSeq = 0;
  const listeners = new Map                                                                  ();

  function addListener(target             , type        , fn          , capture         )           {
    if (fn === null) throw new LuaError("dom.on necesita una función");
    const id = BigInt(++handlerSeq);
    const listener                = (ev) => {
      try {
        // Cada manejador es una ejecución nueva: presupuesto propio, corto.
        H.beginRun(4000);
        H.callAll(fn, [wrapEvent(ev)]);
      } catch (err) {
        console.error(`[lua] error en el manejador de ${type}:`, (err         )?.message ?? err);
      }
    };
    target.addEventListener(type, listener, capture);
    listeners.set(id, { target, type, fn: listener });
    return id;
  }

  function removeListener(id          )       {
    if (typeof id !== "bigint") return;
    const rec = listeners.get(id);
    if (!rec) return;
    rec.target.removeEventListener(rec.type, rec.fn);
    listeners.delete(id);
  }

  // -------------------------------------------------------------- tabla

  const dom = H.newTable();
  const targetOf = (v          )                             => {
    if (v instanceof Table) return nodeOf(v);
    if (typeof v === "string") {
      const found = doc.querySelector(fromBytes(v));
      return found ?? null;
    }
    return undefined;
  };
  const domFns                          = {
    body: () => [wrap(doc.body)],
    head: () => [wrap(doc.head)],
    doc: () => [wrap(doc.documentElement)],
    query: (a) => {
      const found = doc.querySelector(asString(a[0]));
      return [found ? wrap(found) : null];
    },
    all: (a) => [listOf(doc.querySelectorAll(asString(a[0])))],
    create: (a) => [wrap(doc.createElement(asString(a[0])))],
    on: (a) => {
      const target = targetOf(a[0]);
      if (target === undefined || target === null) throw new LuaError("dom.on: no se encuentra el objetivo");
      return [addListener(target, asString(a[1]), a[2], H.truthy(a[3]))];
    },
    off: (a) => (removeListener(a[0]), []),
    ready: (a) => {
      const correr = () => {
        H.beginRun(4000);
        H.callAll(a[0], []);
      };
      if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", correr);
      else correr();
      return [];
    },
    active: () => {
      const el = doc.activeElement;
      return [el instanceof Element ? wrap(el) : null];
    },
    /** El elemento que hay en unas coordenadas de ventana: hace de `elementFromPoint`. */
    point: (a) => {
      const x = Number(H.toNum(a[0] ?? null));
      const y = Number(H.toNum(a[1] ?? null));
      const found = doc.elementFromPoint(x, y);
      return [found instanceof Element ? wrap(found) : null];
    },
    /** Si la pestaña está oculta: `client/partitura.lua` para de sonar con esto. */
    hidden: () => [doc.hidden === true],
    selection: () => {
      const text = win.getSelection?.()?.toString() ?? "";
      return [text ? toBytes(text) : null];
    },
    log: (a) => (console.log(...a.map((v) => fromBytes(H.stringify(v)))), []),
  };
  for (const [name, fn] of Object.entries(domFns)) {
    H.setNative(dom, name, (args) => fn(args));
  }
  H.setGlobal("dom", dom);

  // -------------------------------------------------------------- tiempo

  const timer = H.newTable();
  H.setNative(timer, "after", (a) => {
    const ms = Math.max(0, H.toNum(a[0] ?? null));
    const id = win.setTimeout(() => {
      try {
        H.beginRun(4000);
        H.callAll(a[1], []);
      } catch (err) {
        console.error("[lua] error en timer.after:", (err         )?.message ?? err);
      }
    }, ms);
    return [BigInt(id)];
  });
  H.setNative(timer, "every", (a) => {
    const ms = Math.max(0, H.toNum(a[0] ?? null));
    const id = win.setInterval(() => {
      try {
        H.beginRun(4000);
        H.callAll(a[1], []);
      } catch (err) {
        win.clearInterval(id);
        console.error("[lua] error en timer.every:", (err         )?.message ?? err);
      }
    }, ms);
    return [BigInt(id)];
  });
  H.setNative(timer, "clear", (a) => {
    const id = Number(H.toNum(a[0] ?? null));
    win.clearTimeout(id);
    win.clearInterval(id);
    return [];
  });
  H.setGlobal("timer", timer);

  // --------------------------------------------------------------- audio

  const pool                     = [];
  let soundVolume = 0.9;
  const sound = H.newTable();
  const takePlayer = ()                   => {
    const free = pool.find((p) => p.ended || p.paused);
    if (free) return free;
    if (pool.length < 12) {
      const fresh = new Audio();
      pool.push(fresh);
      return fresh;
    }
    const oldest = pool[0];
    oldest.pause();
    return oldest;
  };
  H.setNative(sound, "play", (a) => {
    const url = asString(a[0]);
    const player = takePlayer();
    player.src = url;
    player.volume = soundVolume;
    player.currentTime = 0;
    void player.play().catch(() => undefined);
    return [];
  });
  H.setNative(sound, "stop", (a) => {
    const url = a.length && a[0] !== null ? asString(a[0]) : null;
    for (const p of pool) {
      if (!url || p.src.endsWith(url)) {
        p.pause();
        p.currentTime = 0;
      }
    }
    return [];
  });
  H.setNative(sound, "playing", () => {
    const t = H.newTable();
    let i = 1;
    for (const p of pool) {
      if (!p.paused && !p.ended) t.rawset(BigInt(i++), toBytes(p.src.split("/").pop() ?? ""));
    }
    return [t];
  });
  H.setNative(sound, "volume", (a) => {
    const v = H.toNum(a[0] ?? null);
    for (const p of pool) p.volume = Math.min(1, Math.max(0, v));
    soundVolume = Math.min(1, Math.max(0, v));
    return [];
  });
  H.setGlobal("sound", sound);

  // ------------------------------------------------------------ memoria

  const store = H.newTable();
  H.setNative(store, "get", (a) => {
    try {
      const v = win.localStorage.getItem(asString(a[0]));
      return [v === null ? null : toBytes(v)];
    } catch {
      return [null];
    }
  });
  H.setNative(store, "set", (a) => {
    try {
      win.localStorage.setItem(asString(a[0]), asString(a[1]));
    } catch {
      /* sin almacenamiento: se ignora en silencio */
    }
    return [];
  });
  H.setGlobal("store", store);

  // ---------------------------------------------------------- ventana

  const winTable = H.newTable();
  H.setNative(winTable, "width", () => [BigInt(win.innerWidth)]);
  H.setNative(winTable, "height", () => [BigInt(win.innerHeight)]);
  H.setNative(winTable, "scrollY", () => [BigInt(Math.round(win.scrollY))]);
  H.setNative(winTable, "scrollTo", (a) => {
    win.scrollTo({ top: Number(H.toNum(a[0] ?? null)), behavior: "smooth" });
    return [];
  });
  H.setNative(winTable, "on", (a) => [
    addListener(win                          , asString(a[0]), a[1], H.truthy(a[2])),
  ]);
  H.setNative(winTable, "url", () => [toBytes(win.location.href)]);
  H.setGlobal("ventana", winTable);
  H.setGlobal("win", winTable);

  return { dom, timer, sound, store, win: winTable, wrap, wrapEvent };
}
