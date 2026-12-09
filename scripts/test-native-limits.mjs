import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import workerThreads from "node:worker_threads";
import { syncBuiltinESMExports } from "node:module";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const runner = path.join(root, "scripts", "lua-wasm.mjs");
fs.mkdirSync(path.join(root, "test-results"), { recursive: true });
const tempDir = fs.mkdtempSync(path.join(root, "test-results", "native-limits-"));
const MAX_SOURCE_BYTES = 64 * 1024;
const MAX_MODULES = 16;
const MAX_MODULE_BYTES = 4 * 1024 * 1024;
const MAX_PROJECT_FILES = 256;
const MAX_PROJECT_PATH_BYTES = 512;
const MAX_TOTAL_MODULE_BYTES = 16 * 1024 * 1024;

let workerCreations = 0;
let lastRequest;
class CountingWorker {
  constructor() {
    workerCreations++;
    this.listeners = new Map();
    queueMicrotask(() => this.#emit("message", { ready: true }));
  }

  on(event, listener) {
    const listeners = this.listeners.get(event) ?? [];
    listeners.push(listener);
    this.listeners.set(event, listeners);
    return this;
  }

  removeAllListeners() {
    this.listeners.clear();
  }

  terminate() {
    return Promise.resolve(0);
  }

  postMessage(message, transferList) {
    lastRequest = { message, transferList };
    this.#emit("message", { id: message.id, ok: true, status: 0, output: "", error: "" });
  }

  #emit(event, message) {
    for (const listener of this.listeners.get(event) ?? []) listener(message);
  }
}

const originalWorker = workerThreads.Worker;
workerThreads.Worker = CountingWorker;
syncBuiltinESMExports();

try {
  const { runWasmLua } = await import("./lua-wasm-node.mjs");

  async function rejectsBeforeWorker(label, source, options, expected) {
    const before = workerCreations;
    await assert.rejects(async () => runWasmLua(source, options), expected, label);
    assert.equal(workerCreations, before, `${label} debe fallar antes de crear el Worker`);
  }

  await rejectsBeforeWorker("fuente de tipo incorrecto", 42, {}, /debe ser texto/);
  await rejectsBeforeWorker("fuente con NUL", "a\0b", {}, /sin NUL/);
  await rejectsBeforeWorker("fuente sobre el límite UTF-8", "á".repeat(32_769), {}, /supera 65536 bytes/);
  await rejectsBeforeWorker("lista de módulos con tipo incorrecto", "return 42", { modules: {} }, /lista/);
  await rejectsBeforeWorker(
    "más módulos que el máximo",
    "return 42",
    { modules: Array.from({ length: MAX_MODULES + 1 }, (_, index) => ({ name: `m${index}`, bytes: new Uint8Array() })) },
    /máximo 16 módulos/,
  );
  await rejectsBeforeWorker(
    "nombre de módulo inválido",
    "return 42",
    { modules: [{ name: "../escape", bytes: new Uint8Array() }] },
    /nombre de módulo C no válido/,
  );
  await rejectsBeforeWorker(
    "nombre de módulo demasiado largo",
    "return 42",
    { modules: [{ name: "x".repeat(129), bytes: new Uint8Array() }] },
    /supera 128 caracteres/,
  );
  await rejectsBeforeWorker(
    "nombres de módulo duplicados",
    "return 42",
    { modules: [{ name: "same", bytes: new Uint8Array() }, { name: "same", bytes: new Uint8Array() }] },
    /duplicado/,
  );
  await rejectsBeforeWorker(
    "bytes con tipo incorrecto",
    "return 42",
    { modules: [{ name: "bad", bytes: "not bytes" }] },
    /bytes no válidos/,
  );
  await rejectsBeforeWorker(
    "módulo por encima del límite individual",
    "return 42",
    { modules: [{ name: "large", bytes: new Uint8Array(MAX_MODULE_BYTES + 1) }] },
    /supera 4194304 bytes/,
  );
  const fourMiB = new Uint8Array(MAX_MODULE_BYTES);
  await rejectsBeforeWorker(
    "módulos por encima del límite agregado",
    "return 42",
    {
      modules: [
        { name: "a", bytes: fourMiB },
        { name: "b", bytes: fourMiB },
        { name: "c", bytes: fourMiB },
        { name: "d", bytes: fourMiB },
        { name: "e", bytes: new Uint8Array([0]) },
      ],
    },
    /superan 16777216 bytes en total/,
  );
  await rejectsBeforeWorker("lista de archivos con tipo incorrecto", "return 42", { files: {} }, /files debe ser una lista/);
  await rejectsBeforeWorker(
    "más archivos que el máximo",
    "return 42",
    { files: Array.from({ length: MAX_PROJECT_FILES + 1 }, (_, index) => ({ path: `f${index}`, bytes: new Uint8Array() })) },
    /máximo 256 archivos/,
  );
  for (const filePath of ["../escape.lua", "/absolute.lua", "a\\b.lua", "a//b.lua", "a/./b.lua", "a/../b.lua", "a/"]) {
    await rejectsBeforeWorker(`ruta hostil ${JSON.stringify(filePath)}`, "return 42", { files: [{ path: filePath, bytes: new Uint8Array() }] }, /ruta de archivo/);
  }
  await rejectsBeforeWorker(
    "ruta UTF-16 mal formada",
    "return 42",
    { files: [{ path: "\uD800.lua", bytes: new Uint8Array() }] },
    /UTF-8 válido/,
  );
  await rejectsBeforeWorker(
    "ruta por encima del límite UTF-8",
    "return 42",
    { files: [{ path: `${"é".repeat(MAX_PROJECT_PATH_BYTES / 2)}a`, bytes: new Uint8Array() }] },
    /ruta del archivo supera 512 bytes/,
  );
  await rejectsBeforeWorker(
    "rutas duplicadas",
    "return 42",
    { files: [{ path: "same.lua", bytes: new Uint8Array() }, { path: "same.lua", bytes: new Uint8Array() }] },
    /duplicada/,
  );
  await rejectsBeforeWorker(
    "conflicto archivo-directorio",
    "return 42",
    { files: [{ path: "pkg", bytes: new Uint8Array() }, { path: "pkg/init.lua", bytes: new Uint8Array() }] },
    /también es directorio/,
  );
  await rejectsBeforeWorker(
    "bytes de archivo con tipo incorrecto",
    "return 42",
    { files: [{ path: "bad.lua", bytes: "not bytes" }] },
    /bytes no válidos/,
  );
  await rejectsBeforeWorker(
    "archivo por encima del límite individual",
    "return 42",
    { files: [{ path: "large.bin", bytes: new Uint8Array(MAX_MODULE_BYTES + 1) }] },
    /supera 4194304 bytes/,
  );
  await rejectsBeforeWorker(
    "archivos y módulos C superan juntos el límite agregado",
    "return 42",
    {
      files: Array.from({ length: 4 }, (_, index) => ({ path: `f${index}.bin`, bytes: fourMiB })),
      modules: [{ name: "extra", bytes: new Uint8Array([0]) }],
    },
    /archivos y módulos C superan 16777216 bytes en total/,
  );

  const sourceAtLimit = "á".repeat(MAX_SOURCE_BYTES / 2);
  assert.equal(Buffer.byteLength(sourceAtLimit), MAX_SOURCE_BYTES);
  assert.equal((await runWasmLua(sourceAtLimit)).ok, true, "la fuente de 64 KiB debe aceptarse");
  assert.equal(lastRequest.message.source, sourceAtLimit);

  const moduleAtLimit = await runWasmLua("return 42", {
    modules: Array.from({ length: 4 }, (_, index) => ({ name: `m${index}`, bytes: fourMiB })),
  });
  assert.equal(moduleAtLimit.ok, true, "cuatro módulos de 4 MiB deben aceptarse en el límite agregado");
  assert.deepEqual(lastRequest.message.modules.map(({ bytes }) => bytes.byteLength), Array(4).fill(MAX_MODULE_BYTES));
  assert.equal(lastRequest.transferList.length, 4);

  const maxModuleCount = await runWasmLua("return 42", {
    modules: Array.from({ length: MAX_MODULES }, (_, index) => ({ name: `m${index}`, bytes: new Uint8Array([index]) })),
  });
  assert.equal(maxModuleCount.ok, true, "16 módulos deben aceptarse");

  const moduleWithLongValidName = await runWasmLua("return 42", {
    modules: [{ name: "x".repeat(128), bytes: new DataView(new Uint8Array([7]).buffer) }],
  });
  assert.equal(moduleWithLongValidName.ok, true, "nombre de 128 caracteres y DataView deben aceptarse");
  assert.deepEqual([...lastRequest.message.modules[0].bytes], [7]);

  const projectAtLimit = await runWasmLua("return 42", {
    files: Array.from({ length: 4 }, (_, index) => ({ path: `lib/f${index}.lua`, bytes: fourMiB })),
  });
  assert.equal(projectAtLimit.ok, true, "16 MiB de archivos del proyecto deben aceptarse en el límite agregado");
  assert.deepEqual(lastRequest.message.files.map(({ bytes }) => bytes.byteLength), Array(4).fill(MAX_MODULE_BYTES));
  assert.equal(lastRequest.transferList.length, 4);

  const maxProjectFileCount = await runWasmLua("return 42", {
    files: Array.from({ length: MAX_PROJECT_FILES }, (_, index) => ({ path: `f${index}`, bytes: new Uint8Array() })),
  });
  assert.equal(maxProjectFileCount.ok, true, "256 archivos del proyecto deben aceptarse");

  const unicodeProjectPath = "é".repeat(MAX_PROJECT_PATH_BYTES / 2);
  const unicodeProjectFile = await runWasmLua("return 42", {
    files: [{ path: unicodeProjectPath, bytes: new DataView(new Uint8Array([7]).buffer) }],
  });
  assert.equal(unicodeProjectFile.ok, true, "una ruta Unicode válida de 512 bytes debe aceptarse");
  assert.deepEqual([...lastRequest.message.files[0].bytes], [7]);

  let nameReads = 0;
  let byteReads = 0;
  const changingModule = {
    get name() {
      return ++nameReads === 1 ? "stable" : "../escape";
    },
    get bytes() {
      return ++byteReads === 1 ? new Uint8Array([9]) : new Uint8Array(MAX_MODULE_BYTES + 1);
    },
  };
  const getterModule = await runWasmLua("return 42", { modules: [changingModule] });
  assert.equal(getterModule.ok, true, "la validación debe usar una instantánea de cada módulo");
  assert.equal(nameReads, 1);
  assert.equal(byteReads, 1);
  assert.equal(lastRequest.message.modules[0].name, "stable");
  assert.deepEqual([...lastRequest.message.modules[0].bytes], [9]);

  let filePathReads = 0;
  let fileByteReads = 0;
  const changingFile = {
    get path() {
      return ++filePathReads === 1 ? "stable.lua" : "../escape.lua";
    },
    get bytes() {
      return ++fileByteReads === 1 ? new Uint8Array([8]) : new Uint8Array(MAX_MODULE_BYTES + 1);
    },
  };
  const getterFile = await runWasmLua("return 42", { files: [changingFile] });
  assert.equal(getterFile.ok, true, "la validación debe usar una instantánea de cada archivo");
  assert.equal(filePathReads, 1);
  assert.equal(fileByteReads, 1);
  assert.equal(lastRequest.message.files[0].path, "stable.lua");
  assert.deepEqual([...lastRequest.message.files[0].bytes], [8]);

  function guardedCli(args, protectedFiles, timeout = 10_000) {
    const preload = `
      import fs from "node:fs";
      import path from "node:path";
      const protectedPaths = new Set(JSON.parse(process.env.SEIS_TONOS_GUARDED_FILES));
      const readFileSync = fs.readFileSync.bind(fs);
      fs.readFileSync = function(file, ...args) {
        if (protectedPaths.has(path.resolve(String(file)))) throw new Error("FULL_FILE_READ_ATTEMPT");
        return readFileSync(file, ...args);
      };
      const openSync = fs.openSync.bind(fs);
      const readSync = fs.readSync.bind(fs);
      const protectedFds = new Set();
      fs.openSync = function(file, ...args) {
        const fd = openSync(file, ...args);
        if (protectedPaths.has(path.resolve(String(file)))) protectedFds.add(fd);
        return fd;
      };
      fs.readSync = function(fd, ...args) {
        if (protectedFds.has(fd)) throw new Error("FULL_FILE_READ_ATTEMPT");
        return readSync(fd, ...args);
      };
    `;
    return spawnSync(process.execPath, ["--import", `data:text/javascript,${encodeURIComponent(preload)}`, runner, ...args], {
      cwd: root,
      encoding: "utf8",
      timeout,
      env: { ...process.env, SEIS_TONOS_GUARDED_FILES: JSON.stringify(protectedFiles) },
    });
  }

  function luaString(value) {
    return `"${Array.from(Buffer.from(value, "utf8"), (byte) => `\\${String(byte).padStart(3, "0")}`).join("")}"`;
  }

  const boundaryFile = path.join(tempDir, "boundary.lua");
  const boundaryPrefix = `arg={[0]=${luaString(boundaryFile)}}\n`;
  const boundaryBody = `return 42${" ".repeat(MAX_SOURCE_BYTES - Buffer.byteLength(boundaryPrefix) - Buffer.byteLength("return 42"))}`;
  assert.equal(Buffer.byteLength(`${boundaryPrefix}${boundaryBody}`), MAX_SOURCE_BYTES);
  fs.writeFileSync(boundaryFile, boundaryBody);
  const cliAtLimit = guardedCli([boundaryFile], []);
  assert.equal(cliAtLimit.status, 0, cliAtLimit.stderr);

  const oversizedSourceFile = path.join(tempDir, "oversized.lua");
  fs.writeFileSync(oversizedSourceFile, new Uint8Array());
  fs.truncateSync(oversizedSourceFile, MAX_SOURCE_BYTES + 1);
  const sourceRead = guardedCli([oversizedSourceFile], [oversizedSourceFile]);
  assert.notEqual(sourceRead.status, 0);
  assert.match(sourceRead.stderr, /supera 65536 bytes/);
  assert.doesNotMatch(sourceRead.stderr, /FULL_FILE_READ_ATTEMPT/);

  const fifoFile = path.join(tempDir, "input.fifo");
  const makeFifo = spawnSync("mkfifo", [fifoFile], { encoding: "utf8" });
  assert.equal(makeFifo.status, 0, makeFifo.stderr);
  const fifoRead = guardedCli([fifoFile], [], 2_000);
  assert.ifError(fifoRead.error);
  assert.notEqual(fifoRead.status, 0);
  assert.match(fifoRead.stderr, /archivo regular/);

  const oversizedModuleFile = path.join(tempDir, "oversized.so");
  fs.writeFileSync(oversizedModuleFile, new Uint8Array());
  fs.truncateSync(oversizedModuleFile, MAX_MODULE_BYTES + 1);
  const moduleRead = guardedCli([`--c-module=large=${oversizedModuleFile}`, "--eval", "return 42"], [oversizedModuleFile]);
  assert.notEqual(moduleRead.status, 0);
  assert.match(moduleRead.stderr, /supera 4194304 bytes/);
  assert.doesNotMatch(moduleRead.stderr, /FULL_FILE_READ_ATTEMPT/);

  const emptyModule = path.join(tempDir, "empty.so");
  const guardedDuplicate = path.join(tempDir, "duplicate-guarded.so");
  const guardedInvalidName = path.join(tempDir, "invalid-name-guarded.so");
  const guardedSeventeenth = path.join(tempDir, "seventeenth-guarded.so");
  const guardedOverTotal = path.join(tempDir, "over-total-guarded.so");
  fs.writeFileSync(emptyModule, new Uint8Array());
  fs.writeFileSync(guardedDuplicate, new Uint8Array());
  fs.writeFileSync(guardedInvalidName, new Uint8Array());
  fs.writeFileSync(guardedSeventeenth, new Uint8Array());
  fs.writeFileSync(guardedOverTotal, new Uint8Array([0]));

  const duplicate = guardedCli([
    `--c-module=demo=${emptyModule}`,
    `--c-module=demo=${guardedDuplicate}`,
    "--eval",
    "return 42",
  ], [guardedDuplicate]);
  assert.notEqual(duplicate.status, 0);
  assert.match(duplicate.stderr, /duplicado/);
  assert.doesNotMatch(duplicate.stderr, /FULL_FILE_READ_ATTEMPT/);

  const invalidName = guardedCli([`--c-module=../bad=${guardedInvalidName}`, "--eval", "return 42"], [guardedInvalidName]);
  assert.notEqual(invalidName.status, 0);
  assert.match(invalidName.stderr, /nombre de módulo C no válido/);
  assert.doesNotMatch(invalidName.stderr, /FULL_FILE_READ_ATTEMPT/);

  const tooManyModules = Array.from({ length: MAX_MODULES }, (_, index) => `--c-module=m${index}=${emptyModule}`);
  tooManyModules.push(`--c-module=m16=${guardedSeventeenth}`, "--eval", "return 42");
  const moduleCount = guardedCli(tooManyModules, [guardedSeventeenth]);
  assert.notEqual(moduleCount.status, 0);
  assert.match(moduleCount.stderr, /máximo 16 módulos/);
  assert.doesNotMatch(moduleCount.stderr, /FULL_FILE_READ_ATTEMPT/);

  const maxModuleFiles = Array.from({ length: 4 }, (_, index) => path.join(tempDir, `max-${index}.so`));
  for (const file of maxModuleFiles) {
    fs.writeFileSync(file, new Uint8Array());
    fs.truncateSync(file, MAX_MODULE_BYTES);
  }
  const overTotalArgs = maxModuleFiles.map((file, index) => `--c-module=m${index}=${file}`);
  overTotalArgs.push(`--c-module=m4=${guardedOverTotal}`, "--eval", "return 42");
  const totalLimit = guardedCli(overTotalArgs, [guardedOverTotal]);
  assert.notEqual(totalLimit.status, 0);
  assert.match(totalLimit.stderr, /superan 16777216 bytes en total/);
  assert.doesNotMatch(totalLimit.stderr, /FULL_FILE_READ_ATTEMPT/);

  console.log("Lua/WASM límites: manifiestos acotados, validación previa a Worker/lectura, rutas, duplicados y tipos pasan");
} finally {
  workerThreads.Worker = originalWorker;
  syncBuiltinESMExports();
  fs.rmSync(tempDir, { recursive: true, force: true });
}