/**
 * Cliente mínimo del protocolo CDP sobre WebSocket, sin Playwright.
 * Node 22+ trae `WebSocket` global, así que no hace falta ninguna dependencia.
 */

export class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.listeners = new Map();
    ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id !== undefined) {
        const waiter = this.pending.get(msg.id);
        if (!waiter) return;
        this.pending.delete(msg.id);
        if (msg.error) waiter.reject(new Error(`${msg.error.message} (${msg.error.code})`));
        else waiter.resolve(msg.result);
        return;
      }
      const list = this.listeners.get(msg.method);
      if (list) for (const fn of list) fn(msg.params);
    });
  }

  /** Abre una pestaña nueva y devuelve una sesión ya conectada a ella. */
  static async attach(port = Number(process.env.CDP_PORT ?? 9222)) {
    const res = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, {
      method: "PUT",
    });
    if (!res.ok) throw new Error(`no se pudo crear la pestaña: ${res.status}`);
    const target = await res.json();
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener("open", resolve, { once: true });
      ws.addEventListener("error", reject, { once: true });
    });
    const cdp = new CDP(ws);
    cdp.targetId = target.id;
    cdp.port = port;
    return cdp;
  }

  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }

  once(method) {
    return new Promise((resolve) => this.on(method, resolve));
  }

  async close() {
    try {
      const p = this.port ?? Number(process.env.CDP_PORT ?? 9222);
      await fetch(`http://127.0.0.1:${p}/json/close/${this.targetId}`);
    } catch {
      /* da igual */
    }
    this.ws.close();
  }
}

/** Espera a que la página termine de cargar y se asiente el diseño. */
export async function settle(cdp, quiet = 450) {
  const loader = cdp.once("Page.loadEventFired");
  await cdp.send("Page.enable");
  await Promise.race([loader, new Promise((r) => setTimeout(r, 4000))]);
  await new Promise((r) => setTimeout(r, quiet));
}

/** Abre una página con un tamaño de ventana concreto. */
export async function openPage(
  url,
  { width = 1280, height = 900, scale = 2, mobile = false, port } = {},
) {
  const cdp = await CDP.attach(port ?? Number(process.env.CDP_PORT ?? 9222));
  await cdp.send("Page.enable");
  // Sin caché: cada medición tiene que ver el HTML recién servido.
  await cdp.send("Network.enable");
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width,
    height,
    deviceScaleFactor: scale,
    mobile,
  });
  const loaded = cdp.once("Page.loadEventFired");
  await cdp.send("Page.navigate", { url });
  await Promise.race([loaded, new Promise((r) => setTimeout(r, 15000))]);
  // Las fuentes de Google llegan después del load; sin esto se mide otra caja.
  await evaluateRaw(cdp, `(async () => { await document.fonts.ready; return true; })()`);
  await new Promise((r) => setTimeout(r, 350));
  return cdp;
}

/** Captura toda la página, o un elemento concreto por selector. */
export async function screenshot(cdp, path, { selector = null, fullPage = false } = {}) {
  const fs = await import("node:fs");
  const params = { format: "png", captureBeyondViewport: true };
  if (selector) {
    const { root } = await cdp.send("DOM.getDocument", { depth: 0 });
    const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector });
    if (!nodeId) throw new Error(`no se encontró ${selector}`);
    const { model } = await cdp.send("DOM.getBoxModel", { nodeId });
    const [x1, y1, , , x3, y3] = model.border;
    params.clip = {
      x: Math.max(0, x1 - 8),
      y: Math.max(0, y1 - 8),
      width: x3 - x1 + 16,
      height: y3 - y1 + 16,
      scale: 1,
    };
  } else if (!fullPage) {
    const metrics = await cdp.send("Page.getLayoutMetrics");
    params.clip = {
      x: 0,
      y: 0,
      width: metrics.cssLayoutViewport.clientWidth,
      height: metrics.cssLayoutViewport.clientHeight,
      scale: 1,
    };
  }
  const { data } = await cdp.send("Page.captureScreenshot", params);
  fs.writeFileSync(path, Buffer.from(data, "base64"));
  return path;
}

async function evaluateRaw(cdp, expression) {
  await cdp.send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
}

/** Ejecuta una expresión en la página y devuelve su valor. */
export async function evaluate(cdp, expression) {
  const { result, exceptionDetails } = await cdp.send("Runtime.evaluate", {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (exceptionDetails) {
    const detalle =
      exceptionDetails.exception?.description ??
      exceptionDetails.exception?.value ??
      exceptionDetails.text ??
      "error en la página";
    throw new Error(String(detalle).split("\n")[0]);
  }
  return result.value;
}
