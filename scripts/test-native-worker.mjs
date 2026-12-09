import assert from "node:assert/strict";
import { Worker } from "node:worker_threads";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const workerUrl = pathToFileURL(path.join(root, "public", "native-lua", "lua-worker.mjs"));
const demoBytes = new Uint8Array(fs.readFileSync(path.join(root, "public", "native-lua", "demo.so")));
const previousSecret = process.env.SEIS_TONOS_PRIVATE;
process.env.SEIS_TONOS_PRIVATE = "host-secret-must-not-leak";
let sequence = 0;

function run(source, options = {}) {
  const { files = [], modules = [], timeoutMs = 5000 } = options;
  const project = Object.hasOwn(options, "files");
  const worker = new Worker(workerUrl, { type: "module" });
  const id = `node-test-${++sequence}`;
  return new Promise((resolve, reject) => {
    let timer = setTimeout(() => finish(reject, new Error("Worker no inició en 10 s")), 10_000);
    let sent = false;
    const finish = (settle, value) => {
      clearTimeout(timer);
      worker.removeAllListeners();
      void worker.terminate();
      settle(value);
    };
    worker.on("message", (message) => {
      if (message.ready && !sent) {
        sent = true;
        clearTimeout(timer);
        timer = setTimeout(() => finish(reject, Object.assign(new Error("timeout"), { name: "TimeoutError" })), timeoutMs);
        const projectFiles = files.map(({ path, bytes }) => ({ path, bytes: new Uint8Array(bytes) }));
        const copies = modules.map(({ name, bytes }) => ({ name, bytes: new Uint8Array(bytes) }));
        worker.postMessage(
          { id, source, project, files: projectFiles, modules: copies },
          [...projectFiles, ...copies].map(({ bytes }) => bytes.buffer),
        );
        return;
      }
      if (message.id === id) finish(resolve, message);
    });
    worker.on("error", (error) => finish(reject, error));
    worker.on("exit", (code) => {
      if (!sent) finish(reject, new Error(`Worker terminó antes de estar listo (${code})`));
    });
  });
}

const nativeModule = await run(`local d=require("demo"); assert(d.answer()==42); assert(d.hostSecret()==nil); assert(d.hostFileVisible()==false); print(d.answer())`, {
  modules: [{ name: "demo", bytes: demoBytes }],
});
assert.deepEqual(
  { ok: nativeModule.ok, status: nativeModule.status, output: nativeModule.output, error: nativeModule.error },
  { ok: true, status: 0, output: "42\n", error: "" },
);

const project = await run(`
  local math=require("lib.math")
  assert(math.answer()==42)
  assert(require("pkg").value=="nested")
  assert(require("demo").answer()=="lua")
  assert(package.path=="/project/?.lua;/project/?/init.lua")
  local loaded=assert(loadfile("lib/math.lua"))
  assert(loaded().answer()==42)
  assert(dofile("pkg/init.lua").value=="nested")
  local payload=assert(io.open("data/payload.bin","rb"))
  local bytes=payload:read("*a")
  payload:close()
  local text=assert(io.open("data/你好.txt","r"))
  local contents=text:read("*a")
  text:close()
  local escaped=io.open("../../etc/passwd","r")
  local first,second,third=string.byte(bytes,1,3)
  print(math.answer(),require("pkg").value,#bytes,first,second,third,contents,escaped==nil)
`, {
  files: [
    { path: "lib/math.lua", bytes: new TextEncoder().encode("return {answer=function() return 42 end}") },
    { path: "pkg/init.lua", bytes: new TextEncoder().encode('return {value="nested"}') },
    { path: "demo.lua", bytes: new TextEncoder().encode('return {answer=function() return "lua" end}') },
    { path: "data/payload.bin", bytes: new Uint8Array([0, 255, 1]) },
    { path: "data/你好.txt", bytes: new TextEncoder().encode("内容") },
  ],
  modules: [{ name: "demo", bytes: demoBytes }],
});
assert.deepEqual(
  { ok: project.ok, output: project.output },
  { ok: true, output: "42\tnested\t3\t0\t255\t1\t内容\ttrue\n" },
  "require, loadfile, dofile, IO, UTF-8 rutas y precedencia Lua sobre C deben usar el proyecto montado",
);

const invalidProject = await run("return 42", {
  files: [{ path: "../escape.lua", bytes: new Uint8Array() }],
});
assert.equal(invalidProject.ok, false);
assert.match(invalidProject.error, /ruta de archivo/);

const emptyProject = await run("print(package.path)", { files: [] });
assert.equal(emptyProject.ok, true);
assert.equal(emptyProject.output, "/project/?.lua;/project/?/init.lua\n");

const wrongSymbol = await run(`require("wrong")`, { modules: [{ name: "wrong", bytes: demoBytes }] });
assert.equal(wrongSymbol.ok, false);
assert.notEqual(wrongSymbol.error, "");

const malformedModule = await run(`require("broken")`, {
  modules: [{ name: "broken", bytes: new Uint8Array([0, 1, 2, 3]) }],
});
assert.equal(malformedModule.ok, false);
assert.notEqual(malformedModule.error, "");
assert.equal((await run(`print(40+2)`)).output, "42\n", "un módulo inválido no debe envenenar Workers posteriores");

const concurrent = await Promise.all([run(`print(6*7)`), run(`print("独立")`)]);
assert.deepEqual(concurrent.map((result) => result.output), ["42\n", "独立\n"]);

let timerFired = false;
const mainThreadTimer = setTimeout(() => { timerFired = true; }, 25);
await assert.rejects(run("while true do end", { timeoutMs: 150 }), { name: "TimeoutError" });
clearTimeout(mainThreadTimer);
assert.equal(timerFired, true, "el hilo de Node debe seguir respondiendo mientras Lua se bloquea");

const afterTimeout = await run(`print(40+2)`);
assert.equal(afterTimeout.output, "42\n", "un Worker nuevo debe funcionar tras cancelar otro");

const traversal = await run(`require("../../../etc/passwd")`);
assert.equal(traversal.ok, false);
assert.doesNotMatch(traversal.error, /root:x:/);

const invalidName = await run("return 42", { modules: [{ name: "../escape", bytes: demoBytes }] });
assert.equal(invalidName.ok, false);
assert.match(invalidName.error, /nombre de módulo C no válido/);

const overlongName = await run("return 42", { modules: [{ name: "x".repeat(129), bytes: demoBytes }] });
assert.equal(overlongName.ok, false);
assert.match(overlongName.error, /supera 128 caracteres/);

const unicodeName = await run("return 42", { modules: [{ name: "ñ", bytes: demoBytes }] });
assert.equal(unicodeName.ok, false);
assert.match(unicodeName.error, /nombre de módulo C no válido/);

const oversizedSource = await run("x".repeat(65 * 1024));
assert.equal(oversizedSource.ok, false);
assert.match(oversizedSource.error, /supera 65536 bytes/);

const oversizedOutput = await run(`print(string.rep("x",70000))`);
assert.equal(oversizedOutput.ok, false);
assert.match(oversizedOutput.error, /output exceeds 65536 bytes/);

if (previousSecret === undefined) delete process.env.SEIS_TONOS_PRIVATE;
else process.env.SEIS_TONOS_PRIVATE = previousSecret;

console.log("Lua/WASM Worker: 16 pruebas; módulos Lua/C, rutas, raíz vacía, ABI inválido, concurrencia y timeout pasan");