import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const runner = path.join(root, "scripts", "lua-wasm.mjs");
const module = path.join(root, "public", "native-lua", "demo.so");

const moduleRun = spawnSync(process.execPath, [
  runner,
  `--c-module=demo=${module}`,
  "--eval",
  `local d=require("demo"); print(d.answer(),arg[0],arg[1],type(process),os.getenv("SEIS_TONOS_PRIVATE")==nil,d.hostSecret()==nil,d.hostFileVisible()==false); local ok,why,code=os.execute("false"); print(ok==nil,why,code)`,
  "argumento",
], {
  cwd: root,
  encoding: "utf8",
  env: { ...process.env, SEIS_TONOS_PRIVATE: "secreto" },
  timeout: 10_000,
});
assert.equal(moduleRun.status, 0, moduleRun.stderr);
assert.equal(moduleRun.stdout, "42\t=(command line)\targumento\tnil\ttrue\ttrue\ttrue\ntrue\texit\t127\n");

const timeout = spawnSync(process.execPath, [
  runner,
  "--timeout=1500",
  "--eval",
  "while true do end",
], { cwd: root, encoding: "utf8", timeout: 5000 });
assert.equal(timeout.status, 124, timeout.stderr);
assert.match(timeout.stderr, /excedió 1500 ms/);

const startupTimeout = spawnSync(process.execPath, [
  runner,
  "--timeout=1",
  "--eval",
  "return 42",
], { cwd: root, encoding: "utf8", timeout: 5000 });
assert.equal(startupTimeout.status, 124, startupTimeout.stderr);
assert.match(startupTimeout.stderr, /incluida la inicialización/);

const deniedExit = spawnSync(process.execPath, [runner, "--eval", "os.exit(0)"], {
  cwd: root,
  encoding: "utf8",
  timeout: 5000,
});
assert.equal(deniedExit.status, 1);
assert.match(deniedExit.stderr, /os\.exit is unavailable/);

console.log("Lua 5.4/WASM CLI: 4 pruebas; C modules, args, env denegado, proceso denegado y deadlines pasan");