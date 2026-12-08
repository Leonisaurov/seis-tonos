#!/usr/bin/env node
/**
 * Prueba de asincronía Lua en Chromium real. Sirve el sitio y una API local en
 * orígenes distintos para comprobar CORS, suspensión, eventos y abort real.
 * Requiere `npm run site:js` y Chromium abierto en CDP_PORT (9231 por defecto).
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { evaluate, openPage } from "./cdp.mjs";
import { fromBytes } from "../src/lexer.ts";
import { transpile } from "../src/emit.ts";

const root = path.resolve(import.meta.dirname, "../site");
if (!fs.existsSync(path.join(root, "index.html"))) {
  throw new Error("falta site/index.html; ejecuta npm run site:js antes de esta prueba");
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const listening = (server) => new Promise((resolve, reject) => {
  server.once("error", reject);
  server.listen(0, "127.0.0.1", () => resolve(server.address().port));
});
const close = (server) => new Promise((resolve) => {
  server.close(() => resolve());
  server.closeAllConnections?.();
});

function staticServer() {
  const mime = {
    ".css": "text/css; charset=utf-8",
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".png": "image/png",
    ".svg": "image/svg+xml",
    ".wav": "audio/wav",
    ".woff2": "font/woff2",
  };
  return http.createServer((req, res) => {
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url ?? "/", "http://site").pathname);
    } catch {
      res.writeHead(400).end("bad path");
      return;
    }
    let file = path.resolve(root, `.${pathname === "/" ? "/index.html" : pathname}`);
    if (!file.startsWith(root + path.sep)) {
      res.writeHead(403).end("forbidden");
      return;
    }
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, "index.html");
    if (!fs.existsSync(file)) {
      res.writeHead(404).end("not found");
      return;
    }
    res.writeHead(200, { "content-type": mime[path.extname(file)] ?? "application/octet-stream", "cache-control": "no-store" });
    fs.createReadStream(file).pipe(res);
  });
}

const queues = new Map();
const waiters = new Map();
function publishRequest(pathname, request) {
  const waiting = waiters.get(pathname);
  if (waiting?.length) waiting.shift()(request);
  else {
    const queued = queues.get(pathname) ?? [];
    queued.push(request);
    queues.set(pathname, queued);
  }
}

function waitForRequest(pathname) {
  const queued = queues.get(pathname);
  if (queued?.length) return Promise.resolve(queued.shift());
  return new Promise((resolve) => {
    const waiting = waiters.get(pathname) ?? [];
    waiting.push(resolve);
    waiters.set(pathname, waiting);
  });
}

function apiServer() {
  return http.createServer((req, res) => {
    const pathname = new URL(req.url ?? "/", "http://api").pathname;
    const headers = { "content-type": "text/plain; charset=utf-8", "access-control-allow-origin": "*" };
    if (req.method === "OPTIONS") {
      res.writeHead(204, {
        ...headers,
        "access-control-allow-methods": "GET, POST, OPTIONS",
        "access-control-allow-headers": "content-type",
      }).end();
      return;
    }
    if (pathname === "/pending" || pathname === "/event" || pathname === "/cancel") {
      const request = {
        req,
        res,
        closed: new Promise((resolve) => res.once("close", () => resolve(!res.writableEnded))),
        respond(status, body, cors = true) {
          if (res.destroyed) return false;
          const responseHeaders = { ...headers };
          if (!cors) delete responseHeaders["access-control-allow-origin"];
          res.writeHead(status, responseHeaders);
          res.end(body);
          return true;
        },
      };
      publishRequest(pathname, request);
      return;
    }
    if (pathname === "/cors-deny") {
      delete headers["access-control-allow-origin"];
      res.writeHead(200, headers).end("cors denied");
      return;
    }
    if (pathname === "/http-error") {
      res.writeHead(503, headers).end("service unavailable");
      return;
    }
    res.writeHead(404, headers).end("not found");
  });
}

async function until(check, label, timeout = 5000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const value = await check();
    if (value) return value;
    await sleep(25);
  }
  throw new Error(`timeout esperando ${label}`);
}

const requestWithin = (pathname, timeout = 8000) => Promise.race([
  waitForRequest(pathname),
  sleep(timeout).then(() => { throw new Error(`timeout esperando la petición HTTP ${pathname}`); }),
]);

function verify(name, condition, detail = "") {
  if (!condition) throw new Error(`${name}: ${detail || "condición falsa"}`);
  console.log(`  ✓ ${name}${detail ? ` — ${detail}` : ""}`);
}

let cdp;
const site = staticServer();
const api = apiServer();
try {
  const sitePort = await listening(site);
  const apiPort = await listening(api);
  const apiBase = `http://127.0.0.1:${apiPort}`;
  cdp = await openPage(`http://127.0.0.1:${sitePort}/`, {
    width: 1280,
    height: 900,
    port: Number(process.env.CDP_PORT ?? 9231),
  });
  verify("boot del paquete en Chromium", await evaluate(cdp, "Boolean(window.__lua?.host)"));

  const source = `async_closed=0
async_handle=task.spawn(function()
  local resource <close> = setmetatable({}, {__close=function() async_closed=async_closed+1 end})
  local response=task.await(web.fetch("${apiBase}/pending"))
  async_meta=response.status..":"..tostring(response.ok)
  async_result=task.await(response:text())
end)
dom.on(dom.body(),"async-cdp",function()
  local response=task.await(web.fetch("${apiBase}/event"))
  event_result=task.await(response:text())
end)
cors_handle=task.spawn(function()
  local ok,err=pcall(function() task.await(web.fetch("${apiBase}/cors-deny")) end)
  cors_ok=ok
  cors_error=err
end)
http_handle=task.spawn(function()
  local response=task.await(web.fetch("${apiBase}/http-error"))
  http_status=response.status
  http_ok=response.ok
  http_body=task.await(response:text())
end)
cancel_closed=0
cancel_resumed=false
cancel_handle=task.spawn(function()
  local resource <close> = setmetatable({}, {__close=function() cancel_closed=cancel_closed+1 end})
  task.await(web.fetch("${apiBase}/cancel"))
  cancel_resumed=true
end)`;
  const generated = transpile(source, { chunkName: "async-cdp" });
  const encoded = Buffer.from(generated).toString("base64");
  await evaluate(cdp, `(async()=>{
    const {main}=await import("data:text/javascript;base64,${encoded}");
    const H=window.__lua.host;
    H.currentSource="async-cdp";
    H.beginRun(4000);
    main(H,[]);
    return true;
  })()`);

  const status = (name) => evaluate(cdp,
    `window.__lua.host.taskStatus(window.__lua.host.globals.rawget(${JSON.stringify(name)}))[0]`);
  const value = (name) => evaluate(cdp,
    `(()=>{const v=window.__lua.host.globals.rawget(${JSON.stringify(name)});return typeof v==="bigint"?Number(v):v})()`);

  const pendingRequest = requestWithin("/pending");
  const eventRequest = requestWithin("/event");
  const cancelRequest = requestWithin("/cancel");
  const pending = await pendingRequest;
  verify("await suspende la tarea", await status("async_handle") === "waiting");
  verify("no ejecuta el código posterior mientras espera", await value("async_result") === null);
  const stepsBefore = await evaluate(cdp, "window.__lua.host.steps");
  await evaluate(cdp, "window.__lua.host.beginRun(0)");
  pending.respond(200, "respuesta 一 controlada");
  await until(async () => await status("async_handle") === "completed", "resolución de fetch");
  verify("la tarea reanuda con texto UTF-8", fromBytes(await value("async_result")) === "respuesta 一 controlada");
  verify("respuesta conserva metadata HTTP", await value("async_meta") === "200:true");
  verify("cierres se ejecutan al finalizar", await value("async_closed") === 1);
  verify("H.steps sigue acumulándose", (await evaluate(cdp, "window.__lua.host.steps")) > stepsBefore);

  await until(async () => await status("cors_handle") === "completed", "rechazo CORS");
  verify("CORS del navegador llega como rechazo Lua", await value("cors_ok") === false &&
    fromBytes(await value("cors_error")).toLowerCase().includes("fetch"));
  await until(async () => await status("http_handle") === "completed", "respuesta HTTP 503");
  verify("HTTP 503 es respuesta, no rechazo", await value("http_status") === 503 &&
    await value("http_ok") === false && fromBytes(await value("http_body")) === "service unavailable");

  await evaluate(cdp, `document.body.dispatchEvent(new Event("async-cdp"))`);
  const event = await eventRequest;
  verify("dom.on ejecuta el callback como tarea awaitable", await value("event_result") === null);
  event.respond(200, "evento async");
  await until(async () => await value("event_result") !== null, "resolución del callback de evento");
  verify("el callback de evento reanuda", fromBytes(await value("event_result")) === "evento async");

  const cancel = await cancelRequest;
  verify("fetch de cancelación queda pendiente", await status("cancel_handle") === "waiting");
  const cancelled = await evaluate(cdp,
    `window.__lua.host.cancelTask(window.__lua.host.globals.rawget("cancel_handle"))`);
  verify("task.cancel ejecuta cierres", cancelled && await value("cancel_closed") === 1);
  verify("cancelación deja estado terminal", await status("cancel_handle") === "cancelled");
  verify("la tarea cancelada no continúa", await value("cancel_resumed") === false);
  verify("AbortController cierra la petición real", await Promise.race([cancel.closed, sleep(3000).then(() => false)]));

  console.log("Chromium: asincronía Lua, CORS, eventos y cancelación completados");
} finally {
  if (cdp) await cdp.close();
  await Promise.all([close(site), close(api)]);
}