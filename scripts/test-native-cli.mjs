import assert from "node:assert/strict";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  MAX_MODULE_BYTES,
  MAX_PROJECT_ENTRIES,
  MAX_PROJECT_FILES,
  MAX_TOTAL_INPUT_BYTES,
} from "../native/lua-input.mjs";
import { openLuaProject } from "./lua-project-files.mjs";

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

fs.mkdirSync(path.join(root, "test-results"), { recursive: true });
const tempDir = fs.mkdtempSync(path.join(root, "test-results", "native-cli-project-"));
try {
  const projectRoot = path.join(tempDir, "project");
  fs.mkdirSync(path.join(projectRoot, "lib"), { recursive: true });
  fs.mkdirSync(path.join(projectRoot, "data"), { recursive: true });
  fs.mkdirSync(path.join(projectRoot, ".git"), { recursive: true });
  fs.mkdirSync(path.join(projectRoot, "node_modules"), { recursive: true });
  fs.writeFileSync(path.join(projectRoot, "main.lua"), [
    'assert(require("lib.answer")==42)',
    'assert(not pcall(require,"node_modules.hidden"))',
    'assert(io.open(".git/hidden.lua","r")==nil)',
    'local data=assert(io.open("data/payload.bin","rb"))',
    'local bytes=data:read("*a")',
    'data:close()',
    'local first,second=string.byte(bytes,1,2)',
    'print(require("lib.answer"),#bytes,first,second,arg[1])',
  ].join("\n"));
  fs.writeFileSync(path.join(projectRoot, "lib", "answer.lua"), "return 42");
  fs.writeFileSync(path.join(projectRoot, ".git", "hidden.lua"), "return true");
  fs.writeFileSync(path.join(projectRoot, "node_modules", "hidden.lua"), "return true");
  fs.writeFileSync(path.join(projectRoot, "data", "payload.bin"), Buffer.from([111, 107]));

  const projectRun = spawnSync(process.execPath, [
    runner,
    `--project-root=${projectRoot}`,
    "--project-file=data/payload.bin",
    path.join(projectRoot, "main.lua"),
    "argumento",
  ], { cwd: root, encoding: "utf8", timeout: 10_000 });
  assert.equal(projectRun.status, 0, projectRun.stderr);
  assert.equal(projectRun.stdout, "42\t2\t111\t107\targumento\n");

  const emptyRoot = path.join(tempDir, "empty");
  fs.mkdirSync(emptyRoot);
  const emptyProject = spawnSync(process.execPath, [
    runner,
    `--project-root=${emptyRoot}`,
    "--eval",
    "print(package.path)",
  ], { cwd: root, encoding: "utf8", timeout: 10_000 });
  assert.equal(emptyProject.status, 0, emptyProject.stderr);
  assert.equal(emptyProject.stdout, "/project/?.lua;/project/?/init.lua\n");

  const missingRoot = spawnSync(process.execPath, [runner, "--project-file=data/file.bin", "--eval", "return 42"], {
    cwd: root,
    encoding: "utf8",
    timeout: 5000,
  });
  assert.equal(missingRoot.status, 1);
  assert.match(missingRoot.stderr, /requiere --project-root/);

  fs.writeFileSync(path.join(tempDir, "outside.lua"), "return false");
  fs.symlinkSync(path.join(tempDir, "outside.lua"), path.join(projectRoot, "symlink.lua"));
  const symlinkProject = spawnSync(process.execPath, [
    runner,
    `--project-root=${projectRoot}`,
    "--eval",
    "return 42",
  ], { cwd: root, encoding: "utf8", timeout: 5000 });
  assert.equal(symlinkProject.status, 1);
  assert.match(symlinkProject.stderr, /symlinks/);
  fs.unlinkSync(path.join(projectRoot, "symlink.lua"));

  const fifo = path.join(projectRoot, "fifo.lua");
  const fifoResult = spawnSync("mkfifo", [fifo], { encoding: "utf8" });
  assert.equal(fifoResult.status, 0, fifoResult.stderr);
  const specialFile = spawnSync(process.execPath, [
    runner,
    `--project-root=${projectRoot}`,
    "--eval",
    "return 42",
  ], { cwd: root, encoding: "utf8", timeout: 5000 });
  assert.equal(specialFile.status, 1);
  assert.match(specialFile.stderr, /no regular/);
  fs.unlinkSync(fifo);

  const countRoot = path.join(tempDir, "count");
  fs.mkdirSync(countRoot);
  for (let index = 0; index < MAX_PROJECT_FILES; index++) {
    fs.writeFileSync(path.join(countRoot, `f${index}.lua`), "");
  }
  const maxFiles = spawnSync(process.execPath, [
    runner,
    `--project-root=${countRoot}`,
    "--eval",
    "print(42)",
  ], { cwd: root, encoding: "utf8", timeout: 10_000 });
  assert.equal(maxFiles.status, 0, maxFiles.stderr);
  assert.equal(maxFiles.stdout, "42\n");
  fs.writeFileSync(path.join(countRoot, "extra.lua"), "");
  const tooManyFiles = spawnSync(process.execPath, [
    runner,
    `--project-root=${countRoot}`,
    "--eval",
    "return 42",
  ], { cwd: root, encoding: "utf8", timeout: 5000 });
  assert.equal(tooManyFiles.status, 1);
  assert.match(tooManyFiles.stderr, new RegExp(`máximo ${MAX_PROJECT_FILES} archivos`));

  const readdirSync = fs.readdirSync;
  let projectReaddirCalls = 0;
  fs.readdirSync = function (...args) {
    projectReaddirCalls++;
    return readdirSync.apply(this, args);
  };
  try {
    assert.throws(() => openLuaProject(countRoot), new RegExp(`máximo ${MAX_PROJECT_FILES} archivos`));
  } finally {
    fs.readdirSync = readdirSync;
  }
  assert.equal(projectReaddirCalls, 0, "el escáner debe enumerar incrementalmente las entradas del proyecto");

  const entriesRoot = path.join(tempDir, "entries");
  fs.mkdirSync(entriesRoot);
  for (let index = 0; index <= MAX_PROJECT_ENTRIES; index++) {
    fs.writeFileSync(path.join(entriesRoot, `entry-${index}`), "");
  }
  assert.throws(
    () => openLuaProject(entriesRoot),
    new RegExp(`supera ${MAX_PROJECT_ENTRIES} entradas examinadas`),
  );

  const quotaRoot = path.join(tempDir, "quota");
  fs.mkdirSync(path.join(quotaRoot, "assets"), { recursive: true });
  const moduleBytes = fs.statSync(module).size;
  const assetSizes = [MAX_MODULE_BYTES, MAX_MODULE_BYTES, MAX_MODULE_BYTES, MAX_MODULE_BYTES - moduleBytes];
  const quotaArgs = [runner, `--project-root=${quotaRoot}`, `--c-module=demo=${module}`];
  for (let index = 0; index < assetSizes.length; index++) {
    const relative = `assets/${index}.bin`;
    const file = path.join(quotaRoot, relative);
    fs.writeFileSync(file, Buffer.alloc(assetSizes[index]));
    quotaArgs.push(`--project-file=${relative}`);
  }
  quotaArgs.push("--eval", "print(42)");
  const exactQuota = spawnSync(process.execPath, quotaArgs, { cwd: root, encoding: "utf8", timeout: 20_000 });
  assert.equal(exactQuota.status, 0, exactQuota.stderr);
  assert.equal(exactQuota.stdout, "42\n");
  const extra = path.join(quotaRoot, "assets", "extra.bin");
  fs.writeFileSync(extra, Buffer.from([1]));
  quotaArgs.splice(quotaArgs.length - 2, 0, "--project-file=assets/extra.bin");
  const overQuota = spawnSync(process.execPath, quotaArgs, { cwd: root, encoding: "utf8", timeout: 5000 });
  assert.equal(overQuota.status, 1);
  assert.match(overQuota.stderr, new RegExp(`supera 0 bytes|superan ${MAX_TOTAL_INPUT_BYTES} bytes`));
} finally {
  fs.rmSync(tempDir, { recursive: true, force: true });
}

console.log("Lua 5.4/WASM CLI: proyectos Lua, assets, root vacío, symlinks, especiales, cuotas y compatibilidad pasan");