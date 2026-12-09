import {
  validateModules,
  validateProjectFiles,
  validateSource,
  validateTimeout,
} from "./lua-input.mjs";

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
  validateSource(source);

  const timeoutMs = validateTimeout(options.timeoutMs ?? 5000);
  const filesOption = options.files;
  const project = filesOption !== undefined;
  const filesInput = filesOption ?? [];
  const modulesInput = options.modules ?? [];
  const { files, totalBytes } = validateProjectFiles(filesInput);
  const { modules } = validateModules(modulesInput, totalBytes);
  const preparedFiles = files.map(({ path, bytes }) => ({ path, bytes: new Uint8Array(bytes) }));
  const preparedModules = modules.map(({ name, bytes }) => ({ name, bytes: new Uint8Array(bytes) }));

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
          const transfer = [...preparedFiles, ...preparedModules].map(({ bytes }) => bytes.buffer);
          worker.postMessage({ id, source, project, files: preparedFiles, modules: preparedModules }, transfer);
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