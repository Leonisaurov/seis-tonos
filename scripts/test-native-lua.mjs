import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const assets = path.join(root, "public", "native-lua");
for (const name of [
  "lua-web.mjs",
  "lua-web.wasm",
  "lua-node.mjs",
  "lua-node.wasm",
  "demo.so",
  "LUA_LICENSE.txt",
  "EMSCRIPTEN_LICENSE.txt",
  "MUSL_COPYRIGHT.txt",
  "LLVM_COMPILER_RT_LICENSE.txt",
]) {
  assert.ok(fs.existsSync(path.join(assets, name)), `falta ${name}; ejecuta npm run native:build`);
}
assert.match(fs.readFileSync(path.join(assets, "LUA_LICENSE.txt"), "utf8"), /Lua 5\.4\.9/);
assert.match(fs.readFileSync(path.join(assets, "EMSCRIPTEN_LICENSE.txt"), "utf8"), /MIT license/);
assert.match(fs.readFileSync(path.join(assets, "MUSL_COPYRIGHT.txt"), "utf8"), /musl as a whole is licensed/);
assert.match(fs.readFileSync(path.join(assets, "LLVM_COMPILER_RT_LICENSE.txt"), "utf8"), /LLVM Exceptions/);

const { default: createModule } = await import(pathToFileURL(path.join(assets, "lua-node.mjs")));
const previousSecret = process.env.SEIS_TONOS_PRIVATE;
process.env.SEIS_TONOS_PRIVATE = "host-secret-must-not-leak";
const runtime = await createModule();
assert.equal(runtime.ccall("make_module_directory", "number", ["string"], ["/modules"]), 0);
const demoBytes = new Uint8Array(fs.readFileSync(path.join(assets, "demo.so")));
function mountModule(name, bytes) {
  const data = new Uint8Array(bytes);
  const status = runtime.ccall("write_module_file", "number", ["string", "array", "number"], [
    `/modules/${name}.so`,
    data,
    data.byteLength,
  ]);
  assert.equal(status, 0);
}
mountModule("demo", demoBytes);
mountModule("wrong", demoBytes);
mountModule("broken", new Uint8Array([0, 1, 2, 3]));

function run(source) {
  const status = runtime.ccall("run_lua", "number", ["string"], [source]);
  return {
    status,
    output: runtime.ccall("get_lua_output", "string", [], []),
    error: runtime.ccall("get_lua_error", "string", [], []),
  };
}

const module = run(
  `local demo=require("demo"); assert(demo.answer()==42); assert(demo.hostSecret()==nil); assert(demo.hostFileVisible()==false); assert(require("demo")==demo); print(demo.answer())`,
);
assert.deepEqual(module, { status: 0, output: "42\n", error: "" });
if (previousSecret === undefined) delete process.env.SEIS_TONOS_PRIVATE;
else process.env.SEIS_TONOS_PRIVATE = previousSecret;

const wrongSymbol = run(`require("wrong")`);
assert.notEqual(wrongSymbol.status, 0);
assert.notEqual(wrongSymbol.error, "");
const malformedModule = run(`require("broken")`);
assert.notEqual(malformedModule.status, 0);
assert.notEqual(malformedModule.error, "");

const values = run(`print("café", nil, true, 7)`);
assert.deepEqual(values, { status: 0, output: "café\tnil\ttrue\t7\n", error: "" });

const ioWrite = run(`local stdout=io.write("café",42); assert(stdout==io.stdout); local previous=io.output(); local f=assert(io.open("/modules/output.txt","w")); io.output(f); assert(io.write("file")==f); io.output(previous); f:close(); local r=assert(io.open("/modules/output.txt","r")); local data=r:read("*a"); r:close(); print("|"..data)`);
assert.deepEqual(ioWrite, { status: 0, output: "café42|file\n", error: "" });

assert.equal(run("").status, 0, "un chunk vacío debe ejecutarse");
const missing = run(`require("missing")`);
assert.notEqual(missing.status, 0);
assert.match(missing.error, /module 'missing' not found/);

const traversal = run(`require("../../../etc/passwd")`);
assert.notEqual(traversal.status, 0);
assert.doesNotMatch(traversal.error, /root:x:/);

const syntax = run("local =");
assert.notEqual(syntax.status, 0);
assert.notEqual(syntax.error, "");

const oversizedOutput = run(`print(string.rep("x", 70000))`);
assert.notEqual(oversizedOutput.status, 0);
assert.match(oversizedOutput.error, /output exceeds 65536 bytes/);
assert.ok(Buffer.byteLength(oversizedOutput.output) <= 65536);

const deniedCapabilities = run(`local file=io.open("/etc/passwd","r"); print(type(process),os.getenv("HOME")==nil,file==nil); local ok,why,code=os.execute("false"); print(ok==nil,why,code)`);
assert.deepEqual(deniedCapabilities, {
  status: 0,
  output: "nil\ttrue\ttrue\ntrue\texit\t127\n",
  error: "",
});

const deniedExit = run(`os.exit(0)`);
assert.notEqual(deniedExit.status, 0);
assert.match(deniedExit.error, /os\.exit is unavailable/);

console.log("Lua 5.4.9/WASM: 12 pruebas; C dynamic require, ABI negativo, Unicode, salida y capacidades pasan");