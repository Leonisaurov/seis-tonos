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
  "lua-input.mjs",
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

function run(source, project = false) {
  const status = runtime.ccall(project ? "run_lua_project" : "run_lua", "number", ["string"], [source]);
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

assert.equal(runtime.ccall("make_project_directory", "number", ["string"], ["/project"]), 0);
assert.equal(runtime.ccall("make_project_directory", "number", ["string"], ["/project/lib"]), 0);
assert.equal(runtime.ccall("make_project_directory", "number", ["string"], ["/project/pkg"]), 0);
assert.equal(runtime.ccall("make_project_directory", "number", ["string"], ["/project/data"]), 0);
const projectFiles = [
  ["/project/lib/math.lua", "return {answer=function() return 42 end}"],
  ["/project/pkg/init.lua", 'return {value="nested"}'],
  ["/project/demo.lua", 'return {answer=function() return "lua" end}'],
  ["/project/data/payload.bin", new Uint8Array([0, 255, 1])],
];
for (const [file, contents] of projectFiles) {
  const bytes = typeof contents === "string" ? new TextEncoder().encode(contents) : contents;
  assert.equal(runtime.ccall("write_project_file", "number", ["string", "array", "number"], [
    file,
    bytes,
    bytes.byteLength,
  ]), 0);
}
assert.notEqual(runtime.ccall("make_project_directory", "number", ["string"], ["/project/../outside"]), 0);
assert.notEqual(runtime.ccall("write_project_file", "number", ["string", "array", "number"], [
  "/project/../outside.lua",
  new Uint8Array(),
  0,
]), 0);
const project = run(`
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
  local first,second,third=string.byte(bytes,1,3)
  print(math.answer(),require("pkg").value,#bytes,first,second,third)
`, true);
assert.deepEqual(project, { status: 0, output: "42\tnested\t3\t0\t255\t1\n", error: "" });
assert.equal(run(`print(package.path=="/project/?.lua;/project/?/init.lua")`).output, "false\n");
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

console.log("Lua 5.4.9/WASM: 13 pruebas; módulos Lua/C, filesystem de proyecto, ABI negativo, Unicode, salida y capacidades pasan");