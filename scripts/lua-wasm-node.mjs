import fs from "node:fs";
import path from "node:path";
import { Worker } from "node:worker_threads";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  validateModules,
  validateProjectFiles,
  validateSource,
  validateTimeout,
} from "../native/lua-input.mjs";

export * from "../native/lua-input.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const workerUrl = pathToFileURL(path.join(root, "public", "native-lua", "lua-worker.mjs"));
let sequence = 0;

export function runWasmLua(source, options = {}) {
  validateSource(source);
  if (!options || typeof options !== "object") throw new TypeError("opciones Lua/WASM no válidas");
  const timeoutMs = validateTimeout(options.timeoutMs ?? 5000);
  const filesOption = options.files;
  const project = filesOption !== undefined;
  const filesInput = filesOption ?? [];
  const modulesInput = options.modules ?? [];
  const { files, totalBytes } = validateProjectFiles(filesInput);
  const { modules } = validateModules(modulesInput, totalBytes);
  if (!fs.existsSync(workerUrl)) throw new Error("falta el backend WASM; ejecuta npm run native:build");

  const preparedFiles = files.map(({ path, bytes }) => ({ path, bytes: new Uint8Array(bytes) }));
  const preparedModules = modules.map(({ name, bytes }) => ({ name, bytes: new Uint8Array(bytes) }));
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
            { id, source, project, files: preparedFiles, modules: preparedModules },
            [...preparedFiles, ...preparedModules].map(({ bytes }) => bytes.buffer),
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