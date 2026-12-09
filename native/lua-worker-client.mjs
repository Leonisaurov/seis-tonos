const MAX_SOURCE_BYTES = 64 * 1024;
const MAX_MODULES = 16;
const MAX_MODULE_NAME_LENGTH = 128;
const MAX_MODULE_BYTES = 4 * 1024 * 1024;
const MAX_TOTAL_MODULE_BYTES = 16 * 1024 * 1024;
const MAX_TIMEOUT_MS = 30_000;
let sequence = 0;

export class LuaWorkerError extends Error {
  constructor(message, { status = null, output = "" } = {}) {
    super(message);
    this.name = "LuaWorkerError";
    this.status = status;
    this.output = output;
  }
}

export function runNativeLua(source, options = {}) {
  if (typeof Worker !== "function") throw new Error("Web Workers no están disponibles");
  if (!options || typeof options !== "object") throw new TypeError("opciones Worker no válidas");
  if (typeof source !== "string" || source.includes("\0")) {
    throw new TypeError("el código Lua debe ser texto sin NUL");
  }
  if (new TextEncoder().encode(source).byteLength > MAX_SOURCE_BYTES) {
    throw new RangeError(`el código Lua supera ${MAX_SOURCE_BYTES} bytes`);
  }

  const timeoutMs = options.timeoutMs ?? 5000;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > MAX_TIMEOUT_MS) {
    throw new RangeError(`timeoutMs debe estar entre 1 y ${MAX_TIMEOUT_MS}`);
  }
  const modules = options.modules ?? [];
  if (!Array.isArray(modules) || modules.length > MAX_MODULES) {
    throw new RangeError(`se admiten como máximo ${MAX_MODULES} módulos C`);
  }
  let total = 0;
  const names = new Set();
  const prepared = modules.map((module) => {
    if (!module || typeof module !== "object") throw new TypeError("módulo C no válido");
    const { name, bytes } = module;
    if (typeof name === "string" && name.length > MAX_MODULE_NAME_LENGTH) {
      throw new RangeError(`el nombre del módulo supera ${MAX_MODULE_NAME_LENGTH} caracteres`);
    }
    if (typeof name !== "string" || !/^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*$/.test(name)) {
      throw new TypeError(`nombre de módulo C no válido: ${name}`);
    }
    if (names.has(name)) throw new TypeError(`módulo C duplicado: ${name}`);
    names.add(name);
    const view = bytes instanceof ArrayBuffer
      ? new Uint8Array(bytes)
      : ArrayBuffer.isView(bytes)
        ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
        : null;
    if (!view) throw new TypeError(`bytes no válidos para el módulo ${name}`);
    if (view.byteLength > MAX_MODULE_BYTES) {
      throw new RangeError(`el módulo ${name} supera ${MAX_MODULE_BYTES} bytes`);
    }
    total += view.byteLength;
    if (total > MAX_TOTAL_MODULE_BYTES) {
      throw new RangeError(`los módulos C superan ${MAX_TOTAL_MODULE_BYTES} bytes en total`);
    }
    return { name, bytes: new Uint8Array(view) };
  });

  const id = `${Date.now()}-${++sequence}`;
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./lua-worker.mjs", import.meta.url), { type: "module" });
    let settled = false;
    let timer;

    const cleanup = () => {
      clearTimeout(timer);
      worker.removeEventListener("message", onMessage);
      worker.removeEventListener("error", onError);
      worker.terminate();
    };
    const fail = (error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };
    const onMessage = (event) => {
      const message = event.data;
      if (message?.ready === true) {
        try {
          const transfer = prepared.map((module) => module.bytes.buffer);
          worker.postMessage({ id, source, modules: prepared }, transfer);
        } catch (error) {
          fail(error);
        }
        return;
      }
      if (message?.id !== id) return;
      settled = true;
      cleanup();
      if (message.ok) resolve({ output: message.output, status: message.status });
      else reject(new LuaWorkerError(message.error, message));
    };
    const onError = (event) => fail(new Error(event.message || "falló el Worker Lua/WASM"));

    timer = setTimeout(() => {
      const error = new Error(`Lua excedió ${timeoutMs} ms; se terminó el Worker`);
      error.name = "TimeoutError";
      fail(error);
    }, timeoutMs);
    worker.addEventListener("message", onMessage);
    worker.addEventListener("error", onError);
  });
}