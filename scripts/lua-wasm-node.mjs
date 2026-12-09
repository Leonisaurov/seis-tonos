import fs from "node:fs";
import path from "node:path";
import { Worker } from "node:worker_threads";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const workerUrl = pathToFileURL(path.join(root, "public", "native-lua", "lua-worker.mjs"));
export const MAX_SOURCE_BYTES = 64 * 1024;
export const MAX_MODULES = 16;
export const MAX_MODULE_NAME_LENGTH = 128;
export const MAX_MODULE_BYTES = 4 * 1024 * 1024;
export const MAX_TOTAL_MODULE_BYTES = 16 * 1024 * 1024;
let sequence = 0;

function validateSource(source) {
  if (typeof source !== "string") throw new TypeError("el código Lua debe ser texto");
  if (source.includes("\0")) throw new TypeError("el código Lua debe ser texto sin NUL");
  if (Buffer.byteLength(source, "utf8") > MAX_SOURCE_BYTES) {
    throw new RangeError(`el código Lua supera ${MAX_SOURCE_BYTES} bytes`);
  }
}

function validateModules(modules) {
  if (!Array.isArray(modules)) throw new TypeError("modules debe ser una lista");
  if (modules.length > MAX_MODULES) throw new RangeError(`se admiten como máximo ${MAX_MODULES} módulos C`);

  let total = 0;
  const names = new Set();
  const validated = modules.map((module) => {
    if (!module || typeof module !== "object") {
      throw new TypeError("módulo C no válido");
    }
    const name = module.name;
    if (typeof name !== "string") throw new TypeError("módulo C no válido");
    if (name.length > MAX_MODULE_NAME_LENGTH) {
      throw new RangeError(`el nombre del módulo supera ${MAX_MODULE_NAME_LENGTH} caracteres`);
    }
    if (!/^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*$/.test(name)) {
      throw new TypeError(`nombre de módulo C no válido: ${name}`);
    }
    if (names.has(name)) throw new TypeError(`módulo C duplicado: ${name}`);
    names.add(name);

    const inputBytes = module.bytes;
    let bytes;
    try {
      bytes = inputBytes instanceof ArrayBuffer
        ? new Uint8Array(inputBytes)
        : ArrayBuffer.isView(inputBytes)
          ? new Uint8Array(inputBytes.buffer, inputBytes.byteOffset, inputBytes.byteLength)
          : null;
    } catch {
      bytes = null;
    }
    if (!bytes) throw new TypeError(`bytes no válidos para el módulo ${name}`);
    if (bytes.byteLength > MAX_MODULE_BYTES) {
      throw new RangeError(`el módulo ${name} supera ${MAX_MODULE_BYTES} bytes`);
    }
    total += bytes.byteLength;
    if (total > MAX_TOTAL_MODULE_BYTES) {
      throw new RangeError(`los módulos C superan ${MAX_TOTAL_MODULE_BYTES} bytes en total`);
    }
    return { name, bytes };
  });
  return validated;
}

export function runWasmLua(source, options = {}) {
  validateSource(source);
  if (!options || typeof options !== "object") throw new TypeError("opciones Lua/WASM no válidas");
  const timeoutMs = options.timeoutMs ?? 5000;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30_000) {
    throw new RangeError("timeoutMs debe estar entre 1 y 30000");
  }
  const modules = validateModules(options.modules ?? []);
  if (!fs.existsSync(workerUrl)) throw new Error("falta el backend WASM; ejecuta npm run native:build");

  const prepared = modules.map(({ name, bytes }) => ({ name, bytes: new Uint8Array(bytes) }));
  const worker = new Worker(workerUrl, { type: "module" });
  const id = `node-${Date.now()}-${++sequence}`;
  return new Promise((resolve, reject) => {
    let settled = false;
    let sent = false;
    let timer = setTimeout(() => {
      const error = new Error(`Lua/WASM excedió ${timeoutMs} ms, incluida la inicialización`);
      error.name = "TimeoutError";
      finish(reject, error);
    }, timeoutMs);

    const cleanup = () => {
      clearTimeout(timer);
      worker.removeAllListeners();
      void worker.terminate();
    };
    const finish = (settle, value) => {
      if (settled) return;
      settled = true;
      cleanup();
      settle(value);
    };
    worker.on("message", (message) => {
      if (message?.ready === true && !sent) {
        sent = true;
        try {
          worker.postMessage(
            { id, source, modules: prepared },
            prepared.map(({ bytes }) => bytes.buffer),
          );
        } catch (error) {
          finish(reject, error);
        }
        return;
      }
      if (message?.id === id) finish(resolve, message);
    });
    worker.on("error", (error) => finish(reject, error));
    worker.on("exit", (code) => {
      if (!settled) finish(reject, new Error(`Worker Lua/WASM terminó sin respuesta (${code})`));
    });
  });
}