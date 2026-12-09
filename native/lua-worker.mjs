const MAX_SOURCE_BYTES = 64 * 1024;
const MAX_MODULES = 16;
const MAX_MODULE_NAME_LENGTH = 128;
const MAX_MODULE_BYTES = 4 * 1024 * 1024;
const MAX_TOTAL_MODULE_BYTES = 16 * 1024 * 1024;
const isNode = typeof process === "object" && Boolean(process.versions?.node);
const nodePort = isNode ? (await import("node:worker_threads")).parentPort : null;
const nodeUrl = isNode ? await import("node:url") : null;
const createModule = isNode
  ? (await import("./lua-node.mjs")).default
  : (await import("./lua-web.mjs")).default;

const locateFile = isNode
  ? (file) => nodeUrl.fileURLToPath(new URL(file, import.meta.url))
  : (file) => new URL(file, import.meta.url).href;

const runtime = await createModule({ locateFile });
const rootStatus = runtime.ccall("make_module_directory", "number", ["string"], ["/modules"]);
if (rootStatus !== 0) throw new Error(`no se pudo crear /modules: ${rootStatus}`);
const directories = new Set(["/modules"]);

function send(value) {
  if (nodePort) nodePort.postMessage(value);
  else globalThis.postMessage(value);
}

function listen(handler) {
  if (nodePort) nodePort.on("message", handler);
  else globalThis.addEventListener("message", (event) => handler(event.data));
}

function validate(request) {
  if (!request || typeof request !== "object") throw new TypeError("solicitud Worker no válida");
  if (typeof request.id !== "string" || request.id.length > 128) {
    throw new TypeError("id de solicitud no válido");
  }
  if (typeof request.source !== "string" || request.source.includes("\0")) {
    throw new TypeError("el código Lua debe ser texto sin NUL");
  }
  if (new TextEncoder().encode(request.source).byteLength > MAX_SOURCE_BYTES) {
    throw new RangeError(`el código Lua supera ${MAX_SOURCE_BYTES} bytes`);
  }
  const modules = request.modules ?? [];
  if (!Array.isArray(modules) || modules.length > MAX_MODULES) {
    throw new RangeError(`se admiten como máximo ${MAX_MODULES} módulos C`);
  }
  let total = 0;
  const names = new Set();
  const prepared = modules.map((module) => {
    if (!module || typeof module !== "object" || typeof module.name !== "string") {
      throw new TypeError("módulo C no válido");
    }
    if (module.name.length > MAX_MODULE_NAME_LENGTH) {
      throw new RangeError(`el nombre del módulo supera ${MAX_MODULE_NAME_LENGTH} caracteres`);
    }
    if (!/^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*$/.test(module.name)) {
      throw new TypeError(`nombre de módulo C no válido: ${module.name}`);
    }
    if (names.has(module.name)) throw new TypeError(`módulo C duplicado: ${module.name}`);
    names.add(module.name);
    const bytes = module.bytes instanceof ArrayBuffer
      ? new Uint8Array(module.bytes)
      : ArrayBuffer.isView(module.bytes)
        ? new Uint8Array(module.bytes.buffer, module.bytes.byteOffset, module.bytes.byteLength)
        : null;
    if (!bytes) throw new TypeError(`bytes no válidos para el módulo ${module.name}`);
    if (bytes.byteLength > MAX_MODULE_BYTES) {
      throw new RangeError(`el módulo ${module.name} supera ${MAX_MODULE_BYTES} bytes`);
    }
    total += bytes.byteLength;
    if (total > MAX_TOTAL_MODULE_BYTES) {
      throw new RangeError(`los módulos C superan ${MAX_TOTAL_MODULE_BYTES} bytes en total`);
    }
    return { name: module.name, bytes: new Uint8Array(bytes) };
  });
  return prepared;
}

function destination(name) {
  return `/modules/${name.split(".").join("/")}.so`;
}

function makeDirectories(file) {
  const pieces = file.split("/").slice(1, -1);
  let directory = "";
  for (const piece of pieces) {
    directory += `/${piece}`;
    if (directories.has(directory)) continue;
    const status = runtime.ccall("make_module_directory", "number", ["string"], [directory]);
    if (status !== 0) throw new Error(`no se pudo crear ${directory}: ${status}`);
    directories.add(directory);
  }
}

function describeError(error) {
  if (error instanceof Error) return `${error.name}: ${error.message}\n${error.stack ?? ""}`;
  if (error && typeof error === "object") {
    const properties = {};
    for (const key of Reflect.ownKeys(error)) {
      try {
        properties[String(key)] = String(error[key]);
      } catch {
        properties[String(key)] = "<no serializable>";
      }
    }
    return JSON.stringify({ type: Object.prototype.toString.call(error), properties });
  }
  return String(error);
}

listen((request) => {
  const id = request && typeof request.id === "string" ? request.id : null;
  const loaded = [];
  try {
    const modules = validate(request);
    for (const module of modules) {
      const file = destination(module.name);
      makeDirectories(file);
      const status = runtime.ccall(
        "write_module_file",
        "number",
        ["string", "array", "number"],
        [file, module.bytes, module.bytes.byteLength],
      );
      if (status !== 0) throw new Error(`no se pudo escribir ${file}: ${status}`);
      loaded.push(file);
    }
    const status = runtime.ccall("run_lua", "number", ["string"], [request.source]);
    const output = runtime.ccall("get_lua_output", "string", [], []);
    const error = runtime.ccall("get_lua_error", "string", [], []);
    send({ id, ok: status === 0, status, output, error });
  } catch (error) {
    send({ id, ok: false, status: null, output: "", error: describeError(error) });
  } finally {
    for (const file of loaded) {
      try {
        runtime.ccall("remove_module_file", "number", ["string"], [file]);
      } catch {}
    }
  }
});

send({ ready: true });