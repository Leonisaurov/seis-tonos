/**
 * Puente de DOM para Lua en el navegador.
 *
 * Instala en un `LuaHost` las tablas `dom`, `timer`, `sound`, `store` y `win`.
 * Está pensado para los programas Lua **traducidos a JavaScript** (emit.ts):
 * cada elemento del navegador es un userdata Lua cuya metatabla lee y escribe
 * propiedades del elemento real, y los eventos llegan como tablas Lua.
 *
 * Las cadenas de Lua son cadenas de bytes (lexer.ts): lo que entra al DOM pasa
 * por `fromBytes` y lo que sale por `toBytes`, así que el programa Lua no tiene
 * que saber en qué idioma está el navegador.
 */

import { LuaError, fromBytes, toBytes } from "./lexer.ts";
import type { LuaHost } from "./luaHost.ts";
import type { LuaFunction, LuaTable, LuaUserdata, LuaValue } from "./luaValues.ts";
import { isTable, isUserdata } from "./luaValues.ts";

/** Propiedades legibles/escribibles del elemento por nombre. */
const READ: Record<string, (el: Element) => LuaValue> = {
  tag: (el) => toBytes(el.tagName.toLowerCase()),
  id: (el) => toBytes(el.id),
  className: (el) => toBytes(el.className),
  text: (el) => toBytes(el.textContent ?? ""),
  textContent: (el) => toBytes(el.textContent ?? ""),
  html: (el) => toBytes((el as HTMLElement).innerHTML ?? ""),
  value: (el) => toBytes((el as HTMLInputElement).value ?? ""),
  visible: (el) => !(el as HTMLElement).hidden && el.clientWidth > 0,
  width: (el) => BigInt(Math.round(el.getBoundingClientRect().width)),
  height: (el) => BigInt(Math.round(el.getBoundingClientRect().height)),
  top: (el) => BigInt(Math.round(el.getBoundingClientRect().top)),
  left: (el) => BigInt(Math.round(el.getBoundingClientRect().left)),
};

const WRITE: Record<string, (el: Element, v: LuaValue) => void> = {
  id: (el, v) => (el.id = asString(v)),
  className: (el, v) => (el.className = asString(v)),
  class: (el, v) => (el.className = asString(v)),
  text: (el, v) => (el.textContent = asString(v)),
  textContent: (el, v) => (el.textContent = asString(v)),
  html: (el, v) => ((el as HTMLElement).innerHTML = asString(v)),
  value: (el, v) => ((el as HTMLInputElement).value = asString(v)),
  hidden: (el, v) => ((el as HTMLElement).hidden = v !== null && v !== false),
};

function asString(v: LuaValue): string {
  if (v === null || v === false) return "";
  if (typeof v === "string") return fromBytes(v);
  return String(v);
}

function luaBytes(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return out;
}

const EVENT_READ: Record<string, (ev: Event) => LuaValue> = {
  type: (ev) => toBytes(ev.type),
  key: (ev) => toBytes((ev as KeyboardEvent).key ?? ""),
  code: (ev) => toBytes((ev as KeyboardEvent).code ?? ""),
  button: (ev) => BigInt((ev as MouseEvent).button ?? 0),
  x: (ev) => BigInt(Math.round((ev as MouseEvent).clientX ?? 0)),
  y: (ev) => BigInt(Math.round((ev as MouseEvent).clientY ?? 0)),
  deltaY: (ev) => BigInt(Math.round((ev as WheelEvent).deltaY ?? 0)),
  pointerId: (ev) => BigInt((ev as PointerEvent).pointerId ?? -1),
  isPrimary: (ev) => (ev as PointerEvent).isPrimary ?? true,
  defaultPrevented: (ev) => ev.defaultPrevented,
};

export interface DomOptions {
  doc?: Document;
  win?: Window & typeof globalThis;
}

type Handler = (args: LuaValue[]) => LuaValue[];

export function installDom(H: LuaHost, options: DomOptions = {}) {
  const doc = options.doc ?? (globalThis as unknown as { document?: Document }).document;
  const win = options.win ?? (globalThis as unknown as Window & typeof globalThis);
  if (!doc) throw new LuaError("no hay documento donde instalar el puente de DOM");

  const evCache = new WeakMap<Event, LuaTable>();
  const elCache = new WeakMap<Element, LuaUserdata>();
  const nodeCache = new WeakMap<LuaUserdata, Element>();

  function wrap(el: Element): LuaUserdata {
    const found = elCache.get(el);
    if (found) return found;
    const userdata = H.newUserdata(el, 0);
    elCache.set(el, userdata);
    nodeCache.set(userdata, el);
    const meta = H.newTable();
    H.setNative(meta, "__index", (args) => [readProp(el, args[1])]);
    H.setNative(meta, "__newindex", (args) => (writeProp(el, args[1], args[2]), []));
    meta.rawset("__name", toBytes("elemento"));
    userdata.meta = meta;
    return userdata;
  }

  function wrapEvent(ev: Event): LuaTable {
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
  function methods(el: Element): Record<string, Handler> {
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
        const d = (el as HTMLElement).dataset as DOMStringMap;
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
        const s = (el as HTMLElement).style;
        const prop = asString(a[0]);
        if (a.length < 2) return [toBytes(s.getPropertyValue(prop) || s[prop as never] || "")];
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
      clear: () => ((el as HTMLElement).innerHTML = "", []),
      focus: () => ((el as HTMLElement).focus?.(), []),
      blur: () => ((el as HTMLElement).blur?.(), []),
      click: () => ((el as HTMLElement).click?.(), []),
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

  function listOf(nodes: NodeListOf<Element> | HTMLCollection): LuaValue {
    const t = H.newTable();
    let i = 1;
    for (const node of Array.from(nodes)) {
      if (node instanceof Element) t.rawset(BigInt(i++), wrap(node));
    }
    return t;
  }

  function nodeOf(v: LuaValue): Element | null {
    return isUserdata(v) ? nodeCache.get(v) ?? null : null;
  }

  function readProp(el: Element, key: LuaValue): LuaValue {
    if (typeof key !== "string") return null;
    const name = fromBytes(key);
    const m = methods(el);
    if (Object.prototype.hasOwnProperty.call(m, name)) {
      const fn = m[name] as Handler;
      // Se documentan con dos puntos (`el:attr("href")`), así que el primer
      // argumento que llega es `self` y se descarta antes del uso.
      return H.fn(`elemento:${name}`, (args) => fn(args.slice(1))) as unknown as LuaFunction;
    }
    const read = READ[name];
    if (read) return read(el);
    const attr = el.getAttribute(name);
    return attr === null ? null : toBytes(attr);
  }

  function writeProp(el: Element, key: LuaValue, value: LuaValue): void {
    if (typeof key !== "string") throw new LuaError("el nombre de la propiedad debe ser una cadena");
    const name = fromBytes(key);
    const write = WRITE[name];
    if (write) return write(el, value);
    if (value === null || value === false) el.removeAttribute(name);
    else el.setAttribute(name, asString(value));
  }

  // ------------------------------------------------------------ eventos

  let handlerSeq = 0;
  const listeners = new Map<bigint, { target: EventTarget; type: string; fn: EventListener }>();
  const taskError = (where: string) => (error: LuaValue) => {
    const message = fromBytes(H.stringify(error));
    H.warnings.push(`${where}: ${message}`);
    console.error(`[lua] error en ${where}:`, message);
  };
  const dispatch = (
    fn: LuaValue,
    args: LuaValue[],
    where: string,
    onError = taskError(where),
    onComplete?: () => void,
  ) => H.dispatchCallback(fn, args, 4000, onError, onComplete);

  function addListener(target: EventTarget, type: string, fn: LuaValue, capture: boolean): LuaValue {
    if (fn === null) throw new LuaError("dom.on necesita una función");
    const id = BigInt(++handlerSeq);
    const listener: EventListener = (ev) => {
      try {
        // Cada manejador es una ejecución nueva: presupuesto propio, corto.
        dispatch(fn, [wrapEvent(ev)], `el manejador de ${type}`);
      } catch (err) {
        console.error(`[lua] error en el manejador de ${type}:`, (err as Error)?.message ?? err);
      }
    };
    target.addEventListener(type, listener, capture);
    listeners.set(id, { target, type, fn: listener });
    return id;
  }

  function removeListener(id: LuaValue): void {
    if (typeof id !== "bigint") return;
    const rec = listeners.get(id);
    if (!rec) return;
    rec.target.removeEventListener(rec.type, rec.fn);
    listeners.delete(id);
  }

  // -------------------------------------------------------------- tabla

  const dom = H.newTable();
  const targetOf = (v: LuaValue): Element | null | undefined => {
    if (isUserdata(v)) return nodeOf(v);
    if (typeof v === "string") {
      const found = doc.querySelector(fromBytes(v));
      return found ?? null;
    }
    return undefined;
  };
  const domFns: Record<string, Handler> = {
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
        dispatch(a[0] ?? null, [], "dom.ready");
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

  // --------------------------------------------------------------- web fetch

  const responses = new WeakMap<LuaUserdata, { response: Response; controller: AbortController | null; url: URL }>();
  const responseMethods = H.newTable();
  const responseOf = (value: LuaValue) => {
    if (!isUserdata(value)) throw new LuaError("web.Response method expects a response");
    const payload = responses.get(value);
    if (!payload) throw new LuaError("invalid web.Response userdata");
    return payload;
  };
  H.setNative(responseMethods, "text", (args) => {
    const payload = responseOf(args[0] ?? null);
    const future = Promise.resolve().then(() => payload.response.text()).then((text) => [toBytes(text)]);
    return [H.createFuture(future, () => payload.controller?.abort())];
  });
  H.setNative(responseMethods, "bytes", (args) => {
    const payload = responseOf(args[0] ?? null);
    const future = Promise.resolve()
      .then(() => payload.response.arrayBuffer())
      .then((buffer) => [luaBytes(new Uint8Array(buffer))]);
    return [H.createFuture(future, () => payload.controller?.abort())];
  });
  const web = H.newTable();
  H.setNative(web, "fetch", (args) => {
    const capability = H.webFetch;
    if (!capability) throw new LuaError("web.fetch is disabled by the host");
    if (typeof args[0] !== "string") throw new LuaError("web.fetch expects a URL string");
    let url: URL;
    try {
      url = new URL(fromBytes(args[0]), win.location.href);
    } catch (err) {
      throw new LuaError(`web.fetch: invalid URL: ${(err as Error)?.message ?? err}`);
    }
    if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password) {
      throw new LuaError("web.fetch only allows credential-free HTTP(S) URLs");
    }
    const options = args[1] ?? null;
    if (options !== null && !isTable(options)) throw new LuaError("web.fetch options must be a table");
    const method = isTable(options) ? options.rawget(toBytes("method")) : null;
    const body = isTable(options) ? options.rawget(toBytes("body")) : null;
    const rawHeaders = isTable(options) ? options.rawget(toBytes("headers")) : null;
    if (method !== null && typeof method !== "string") throw new LuaError("web.fetch method must be a string");
    if (body !== null && typeof body !== "string") throw new LuaError("web.fetch body must be a string");
    if (rawHeaders !== null && !isTable(rawHeaders)) throw new LuaError("web.fetch headers must be a table");
    const headers: Record<string, string> = {};
    if (isTable(rawHeaders)) {
      for (const key of rawHeaders.keys()) {
        if (typeof key !== "string") throw new LuaError("web.fetch header names must be strings");
        const value = rawHeaders.rawget(key);
        if (typeof value !== "string") throw new LuaError("web.fetch header values must be strings");
        headers[fromBytes(key)] = fromBytes(value);
      }
    }
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    const init: RequestInit = {
      method: typeof method === "string" ? fromBytes(method) : "GET",
      headers,
      credentials: "omit",
      redirect: capability.allowRedirects ? "follow" : "error",
      ...(body === null ? {} : { body: fromBytes(body) }),
      ...(controller ? { signal: controller.signal } : {}),
    };
    if (capability.allow && !capability.allow(url, init)) {
      throw new LuaError(`web.fetch denied by host policy: ${url.href}`);
    }
    const future = Promise.resolve().then(() => capability.fetcher.call(globalThis, url, init)).then((response) => {
      const userdata = H.newUserdata(response, 0);
      responses.set(userdata, { response, controller, url });
      const meta = H.newTable();
      meta.rawset("__name", toBytes("web.Response"));
      H.setNative(meta, "__index", (values) => {
        const payload = responseOf(values[0] ?? null);
        const key = values[1];
        if (key === toBytes("status")) return [BigInt(payload.response.status)];
        if (key === toBytes("ok")) return [payload.response.ok];
        if (key === toBytes("url")) return [toBytes(payload.response.url || payload.url.href)];
        if (key === toBytes("text") || key === toBytes("bytes")) return [responseMethods.rawget(key)];
        return [null];
      });
      userdata.meta = meta;
      return [userdata];
    });
    return [H.createFuture(future, () => controller?.abort())];
  });
  H.setGlobal("web", web);

  // -------------------------------------------------------------- tiempo

  const timer = H.newTable();
  H.setNative(timer, "after", (a) => {
    const ms = Math.max(0, H.toNum(a[0] ?? null));
    const id = win.setTimeout(() => {
      try {
        dispatch(a[1] ?? null, [], "timer.after");
      } catch (err) {
        console.error("[lua] error en timer.after:", (err as Error)?.message ?? err);
      }
    }, ms);
    return [BigInt(id)];
  });
  H.setNative(timer, "every", (a) => {
    const ms = Math.max(0, H.toNum(a[0] ?? null));
    const id = win.setInterval(() => {
      try {
        dispatch(a[1] ?? null, [], "timer.every", (error) => {
          win.clearInterval(id);
          taskError("timer.every")(error);
        });
      } catch (err) {
        win.clearInterval(id);
        console.error("[lua] error en timer.every:", (err as Error)?.message ?? err);
      }
    }, ms);
    return [BigInt(id)];
  });
  /*
   * `timer.frame(fn)`: un bucle de fotograma, al ritmo del navegador
   * (`requestAnimationFrame`, ~60 por segundo) y con los milisegundos
   * transcurridos como argumento. Es lo que necesita una animación de verdad:
   * `timer.every(60)` da 16 fotogramas por segundo y un objeto que cae a saltos
   * de 12 px, que es como no se juega.
   *
   * El id es **negativo** para no chocar con los de `setTimeout`/`setInterval`
   * (son contadores distintos del navegador y sus números se pisan): `timer.clear`
   * mira el signo. Al cancelar no se llama a `cancelAnimationFrame`: se quita del
   * registro y el fotograma que estaba en vuelo sale en la primera comprobación,
   * así no hay forma de cancelar el bucle de otro por un id repetido.
   */
  const frames = new Set<number>();
  // El handle del fotograma que está en vuelo de cada bucle, para poder
  // cancelarlo de verdad: si no, el `requestAnimationFrame` ya programado vuelve
  // a entrar y el bucle renace después de `timer.clear`.
  const pendingFrame = new Map<number, number>();
  const frameTasks = new Map<number, LuaUserdata>();
  let frameSeq = 0;
  const stopFrame = (id: number) => {
    frames.delete(id);
    const task = frameTasks.get(id);
    if (task) {
      frameTasks.delete(id);
      if (H.taskStatus(task)[0] === "waiting") H.cancelTask(task);
    }
    const handle = pendingFrame.get(id);
    if (handle !== undefined) {
      pendingFrame.delete(id);
      const w = win as unknown as { cancelAnimationFrame?: (h: number) => void };
      if (typeof w.cancelAnimationFrame === "function") w.cancelAnimationFrame(handle);
      win.clearTimeout(handle as unknown as number);
    }
  };
  H.setNative(timer, "frame", (a) => {
    const id = ++frameSeq;
    frames.add(id);
    let inicio: number | null = null;
    const programar = () => {
      const w = win as unknown as { requestAnimationFrame?: (cb: (t: number) => void) => number };
      if (typeof w.requestAnimationFrame === "function") pendingFrame.set(id, w.requestAnimationFrame(paso));
      else pendingFrame.set(id, win.setTimeout(() => paso(Date.now()), 16) as unknown as number);
    };
    function paso(t: number) {
      pendingFrame.delete(id);
      if (!frames.has(id)) return;
      const ahora = typeof t === "number" && Number.isFinite(t) ? t : Date.now();
      if (inicio === null) inicio = ahora;
      try {
        // `frame(fn)`: el callback es el PRIMER argumento (en `after`/`every`
        // hay dos, el retardo delante, y por eso allí es `a[1]`).
        const handle = dispatch(
          a[0] ?? null,
          [ahora - inicio],
          "timer.frame",
          (error) => {
            stopFrame(id);
            taskError("timer.frame")(error);
          },
          () => {
            frameTasks.delete(id);
            if (frames.has(id)) programar();
          },
        );
        if (handle === null && frames.has(id)) programar();
        else if (handle && ["running", "waiting"].includes(String(H.taskStatus(handle)[0]))) frameTasks.set(id, handle);
      } catch (err) {
        stopFrame(id);
        console.error("[lua] error en timer.frame:", (err as Error)?.message ?? err);
        return;
      }
    }
    programar();
    return [BigInt(-id)];
  });
  H.setNative(timer, "clear", (a) => {
    const id = Number(H.toNum(a[0] ?? null));
    if (id < 0) {
      stopFrame(-id);
      return [];
    }
    win.clearTimeout(id);
    win.clearInterval(id);
    return [];
  });
  H.setGlobal("timer", timer);

  // --------------------------------------------------------------- audio

  const pool: HTMLAudioElement[] = [];
  let soundVolume = 0.9;
  const sound = H.newTable();
  const takePlayer = (): HTMLAudioElement => {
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
    // Volumen por nota opcional: `sound.play(url, 0.8)`. Hace falta porque
    // `sound.volume` es global y se aplica al reproductor ya sonando: llamarlo
    // después de `play` cambia la nota SIGUIENTE, no la que acaba de empezar.
    const vol = a.length > 1 && a[1] !== null ? Math.min(1, Math.max(0, H.toNum(a[1]))) : soundVolume;
    player.volume = vol;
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

  /*
   * `store`: el localStorage de la pestaña, con la misma tolerancia en los
   * cuatro métodos. Ninguno lanza nunca: si el navegador bloquea el
   * almacenamiento (cookies de terceros, modo privado, cuota llena) `get` da
   * `nil` y `set`, `remove` y `clear` no hacen nada. Un programa de la página
   * puede depender de `store` para una preferencia menor y tiene que seguir
   * funcionando sin ella.
   *
   *   store.get(clave)         → la cadena guardada, o nil
   *   store.set(clave, valor)  → guarda; nada si está bloqueado
   *   store.remove(clave)      → borra una clave; nada si está bloqueado
   *   store.clear()            → vacía el almacenamiento; nada si está bloqueado
   */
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
  H.setNative(store, "remove", (a) => {
    try {
      win.localStorage.removeItem(asString(a[0]));
    } catch {
      /* sin almacenamiento: se ignora en silencio */
    }
    return [];
  });
  H.setNative(store, "clear", () => {
    try {
      win.localStorage.clear();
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
    addListener(win as unknown as EventTarget, asString(a[0]), a[1], H.truthy(a[2])),
  ]);
  H.setNative(winTable, "url", () => [toBytes(win.location.href)]);
  H.setGlobal("ventana", winTable);
  H.setGlobal("win", winTable);

  return { dom, timer, sound, store, win: winTable, wrap, wrapEvent };
}
