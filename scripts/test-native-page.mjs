import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { evaluate, openPage } from "./cdp.mjs";

const root = path.resolve(import.meta.dirname, "../site");
const cdpPort = Number(process.env.CDP_PORT ?? 9231);
for (const name of [
  "index.html",
  "native-lua/lua-input.mjs",
  "native-lua/lua-worker-client.mjs",
  "native-lua/demo.html",
  "native-lua/demo.css",
  "native-lua/demo.js",
  "native-lua/lua-web.wasm",
  "native-lua/demo.so",
  "native-lua/LUA_LICENSE.txt",
  "native-lua/EMSCRIPTEN_LICENSE.txt",
  "native-lua/MUSL_COPYRIGHT.txt",
  "native-lua/LLVM_COMPILER_RT_LICENSE.txt",
]) {
  assert.ok(fs.existsSync(path.join(root, name)), `falta site/${name}; ejecuta npm run site:native`);
}
assert.equal(fs.existsSync(path.join(root, "native-lua/lua-node.mjs")), false, "el sitio no debe publicar glue con soporte Node");
const demoHtml = fs.readFileSync(path.join(root, "native-lua/demo.html"), "utf8");
assert.equal((demoHtml.match(/<script\b/gi) ?? []).length, 1);
assert.match(demoHtml, /<script type="module" src="\.\/demo\.js"><\/script>/);
assert.doesNotMatch(demoHtml, /<script\b[^>]*>[^<]/s, "la demo no debe tener JavaScript en línea");
assert.match(fs.readFileSync(path.join(root, "sitemap.xml"), "utf8"), /native-lua\/demo\.html/);

const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".so": "application/octet-stream",
  ".wasm": "application/wasm",
};
const server = http.createServer((request, response) => {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(request.url ?? "/", "http://site").pathname);
  } catch {
    response.writeHead(400).end("bad path");
    return;
  }
  const sitePath = pathname.startsWith("/seis-tonos/") ? pathname.slice("/seis-tonos".length) : pathname;
  const file = path.resolve(root, `.${sitePath === "/" ? "/index.html" : sitePath}`);
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    response.writeHead(404).end("not found");
    return;
  }
  response.writeHead(200, {
    "content-type": mime[path.extname(file)] ?? "application/octet-stream",
    "cache-control": "no-store",
    "content-security-policy": "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'",
  });
  fs.createReadStream(file).pipe(response);
});

await new Promise((resolve, reject) => {
  server.once("error", reject);
  server.listen(0, "127.0.0.1", resolve);
});

let cdp;
try {
  const url = `http://127.0.0.1:${server.address().port}/index.html`;
  cdp = await openPage(url, { width: 1280, height: 900, port: cdpPort });
  const result = await evaluate(cdp, `(async () => {
    const { runNativeLua } = await import(new URL("/native-lua/lua-worker-client.mjs", location.href));
    const moduleResponse = await fetch("/native-lua/demo.so");
    if (!moduleResponse.ok) throw new Error("no se pudo cargar demo.so");
    const demoBytes = new Uint8Array(await moduleResponse.arrayBuffer());
    let nativeModule;
    try {
      nativeModule = await runNativeLua(
        'local d=require("demo"); assert(d.answer()==42); assert(d.hostSecret()==nil); assert(d.hostFileVisible()==false); local out=io.write("C",d.answer()); assert(out==io.stdout); print("!")',
        { modules: [{ name: "demo", bytes: demoBytes }] },
      );
    } catch (error) {
      return { diagnostic: {
        name: error.name,
        message: String(error.message),
        status: error.status,
        output: error.output,
        stack: String(error.stack),
      } };
    }
    const encoder = new TextEncoder();
    const projectSource = [
      'local answer=require("lib.answer")',
      'assert(answer==42)',
      'assert(require("pkg").value=="nested")',
      'assert(require("demo").answer()=="lua")',
      'assert(package.path=="/project/?.lua;/project/?/init.lua")',
      'local chunk=assert(loadfile("lib/answer.lua"))',
      'assert(chunk()==42)',
      'assert(dofile("pkg/init.lua").value=="nested")',
      'local data=assert(io.open("data.txt","r"))',
      'local content=data:read("*a")',
      'data:close()',
      'print(answer,require("pkg").value,content)',
    ].join("\\n");
    const project = await runNativeLua(projectSource, {
      files: [
        { path: "lib/answer.lua", bytes: encoder.encode("return 42") },
        { path: "pkg/init.lua", bytes: encoder.encode('return {value="nested"}') },
        { path: "demo.lua", bytes: encoder.encode('return {answer=function() return "lua" end}') },
        { path: "data.txt", bytes: encoder.encode("datos") },
      ],
      modules: [{ name: "demo", bytes: demoBytes }],
    });
    const emptyProject = await runNativeLua("print(package.path)", { files: [] });
    let unsafePathRejected = false;
    try { runNativeLua("return 42", { files: [{ path: "../escape.lua", bytes: new Uint8Array() }] }); }
    catch (error) { unsafePathRejected = error instanceof TypeError && error.message.includes("ruta de archivo"); }
    const concurrent = await Promise.all([
      runNativeLua('print(6*7)'),
      runNativeLua('print("你好")'),
    ]);
    let timerFired = false;
    const timer = setTimeout(() => { timerFired = true; }, 25);
    let timeoutName = "";
    try { await runNativeLua("while true do end", { timeoutMs: 150 }); }
    catch (error) { timeoutName = error.name; }
    clearTimeout(timer);
    const afterTimeout = await runNativeLua("print(40+2)");
    let traversalError = "";
    try { await runNativeLua('require("../../../etc/passwd")'); }
    catch (error) { traversalError = error.message; }
    const rejectModule = async (name, bytes) => {
      try { await runNativeLua('require("' + name + '")', { modules: [{ name, bytes }] }); return false; }
      catch (error) { return typeof error.message === "string" && error.message.length > 0; }
    };
    const wrongSymbolRejected = await rejectModule("wrong", demoBytes);
    const malformedModuleRejected = await rejectModule("broken", new Uint8Array([0,1,2,3]));
    const afterBadModule = await runNativeLua("print(40+2)");
    let longNameRejected = false;
    try { runNativeLua("return 42", { modules: [{ name: "x".repeat(129), bytes: demoBytes }] }); }
    catch (error) { longNameRejected = error.name === "RangeError"; }
    let unicodeNameRejected = false;
    try { runNativeLua("return 42", { modules: [{ name: "ñ", bytes: demoBytes }] }); }
    catch (error) { unicodeNameRejected = error.name === "TypeError"; }
    return {
      nativeModule: nativeModule.output,
      project: project.output,
      emptyProject: emptyProject.output,
      unsafePathRejected,
      concurrent: concurrent.map((item) => item.output),
      timerFired,
      timeoutName,
      afterTimeout: afterTimeout.output,
      traversalRejected: traversalError.includes("module") && !traversalError.includes("root:x:"),
      wrongSymbolRejected,
      malformedModuleRejected,
      afterBadModule: afterBadModule.output,
      longNameRejected,
      unicodeNameRejected,
    };
  })()`);
  assert.deepEqual(result, {
    nativeModule: "C42!\n",
    project: "42\tnested\tdatos\n",
    emptyProject: "/project/?.lua;/project/?/init.lua\n",
    unsafePathRejected: true,
    concurrent: ["42\n", "你好\n"],
    timerFired: true,
    timeoutName: "TimeoutError",
    afterTimeout: "42\n",
    traversalRejected: true,
    wrongSymbolRejected: true,
    malformedModuleRejected: true,
    afterBadModule: "42\n",
    longNameRejected: true,
    unicodeNameRejected: true,
  });

  const demoCdp = await openPage(new URL("/seis-tonos/native-lua/demo.html", url).href, {
    width: 1280,
    height: 900,
    port: cdpPort,
  });
  try {
    const demoOutput = await evaluate(demoCdp, `new Promise((resolve, reject) => {
      const source = document.querySelector("#source");
      const output = document.querySelector("#output");
      const status = document.querySelector("#status");
      source.value = "print(6*7)";
      document.querySelector("#run").click();
      const started = Date.now();
      const timer = setInterval(() => {
        if (status.dataset.state === "done") {
          clearInterval(timer);
          resolve(output.textContent);
        } else if (status.dataset.state === "error") {
          clearInterval(timer);
          reject(new Error(status.textContent));
        } else if (Date.now() - started > 10000) {
          clearInterval(timer);
          reject(new Error("la demo pública no terminó"));
        }
      }, 25);
    })`);
    assert.equal(demoOutput, "42\n");
  } finally {
    await demoCdp.close();
  }
  console.log("Chromium Lua/WASM Worker: 15 verificaciones pasan (proyectos, demo pública, CSP, límites y concurrencia)");
} finally {
  if (cdp) await cdp.close();
  await new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections?.();
  });
}