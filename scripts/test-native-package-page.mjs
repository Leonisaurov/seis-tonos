import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { evaluate, openPage } from "./cdp.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const rootPackage = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const tarball = path.join(root, "dist", `seis-tonos-native-lua-${rootPackage.version}.tgz`);
assert.ok(fs.existsSync(tarball), "falta el tarball; ejecuta npm run native:package");

fs.mkdirSync(path.join(root, "test-results"), { recursive: true });
const tempDir = fs.mkdtempSync(path.join(root, "test-results", "native-package-page-"));
execFileSync("tar", ["-xzf", tarball, "-C", tempDir]);
const staticRoot = path.join(tempDir, "package", "public");
const cdpPort = Number(process.env.CDP_PORT ?? 9231);
const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".so": "application/octet-stream",
  ".txt": "text/plain; charset=utf-8",
  ".wasm": "application/wasm",
};
const server = http.createServer((request, response) => {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(request.url ?? "/", "http://package").pathname);
  } catch {
    response.writeHead(400).end("bad path");
    return;
  }
  const sitePath = pathname.startsWith("/seis-tonos/") ? pathname.slice("/seis-tonos".length) : pathname;
  const file = path.resolve(staticRoot, `.${sitePath}`);
  if (!file.startsWith(staticRoot + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    response.writeHead(404).end("not found");
    return;
  }
  response.writeHead(200, {
    "content-type": mime[path.extname(file)] ?? "application/octet-stream",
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
  const url = `http://127.0.0.1:${server.address().port}/seis-tonos/native-lua/demo.html`;
  cdp = await openPage(url, { width: 1280, height: 900, port: cdpPort });
  const output = await evaluate(cdp, `new Promise((resolve, reject) => {
    document.querySelector("#source").value = "print(6*7)";
    document.querySelector("#run").click();
    const status = document.querySelector("#status");
    const started = Date.now();
    const timer = setInterval(() => {
      if (status.dataset.state === "done") {
        clearInterval(timer);
        resolve(document.querySelector("#output").textContent);
      } else if (status.dataset.state === "error") {
        clearInterval(timer);
        reject(new Error(status.textContent));
      } else if (Date.now() - started > 10000) {
        clearInterval(timer);
        reject(new Error("el runtime extraído no terminó"));
      }
    }, 25);
  })`);
  assert.equal(output, "42\n");
  console.log("Paquete Lua/WASM extraído: API browser y Worker pasan bajo CSP y URL prefijada");
} finally {
  if (cdp) await cdp.close();
  await new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections?.();
  });
  fs.rmSync(tempDir, { recursive: true, force: true });
}