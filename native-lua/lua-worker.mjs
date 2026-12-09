import { validateModules, validateProjectFiles, validateSource } from "./lua-input.mjs";

const INPUT_CHUNK_BYTES = 16 * 1024;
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
const projectDirectories = new Set();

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
  if (request.project !== undefined && typeof request.project !== "boolean") {
    throw new TypeError("indicador de proyecto no válido");
  }
  validateSource(request.source);
  const { files, totalBytes } = validateProjectFiles(request.files ?? []);
  const { modules } = validateModules(request.modules ?? [], totalBytes);
  return { files, modules, project: request.project === true || files.length > 0 };
}

function moduleDestination(name) {
  return `/modules/${name.split(".").join("/")}.so`;
}

function projectDestination(filePath) {
  return `/project/${filePath}`;
}

function makeDirectories(file, root, directories, makeDirectory) {
  const pieces = file.split("/").slice(1, -1);
  let directory = "";
  for (const piece of pieces) {
    directory += `/${piece}`;
    if (directories.has(directory)) continue;
    const status = runtime.ccall(makeDirectory, "number", ["string"], [directory]);
    if (status !== 0) throw new Error(`no se pudo crear ${directory}: ${status}`);
    directories.add(directory);
  }
  if (!directories.has(root)) {
    const status = runtime.ccall(makeDirectory, "number", ["string"], [root]);
    if (status !== 0) throw new Error(`no se pudo crear ${root}: ${status}`);
    directories.add(root);
  }
}

function writeChunks(functionName, file, bytes) {
  let offset = 0;
  let first = true;
  while (first || offset < bytes.byteLength) {
    first = false;
    const end = Math.min(offset + INPUT_CHUNK_BYTES, bytes.byteLength);
    const chunk = bytes.subarray(offset, end);
    const status = runtime.ccall(
      functionName,
      "number",
      ["string", "array", "number", "number"],
      [file, chunk, chunk.byteLength, offset],
    );
    if (status !== 0) throw new Error(`no se pudo escribir ${file} en offset ${offset}: ${status}`);
    offset = end;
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
  const projectFiles = [];
  try {
    const { files, modules, project } = validate(request);
    if (project && !projectDirectories.has("/project")) {
      const status = runtime.ccall("make_project_directory", "number", ["string"], ["/project"]);
      if (status !== 0) throw new Error(`no se pudo crear /project: ${status}`);
      projectDirectories.add("/project");
    }
    for (const projectFile of files) {
      const file = projectDestination(projectFile.path);
      makeDirectories(file, "/project", projectDirectories, "make_project_directory");
      projectFiles.push(file);
      writeChunks("write_project_file_chunk", file, projectFile.bytes);
    }
    for (const module of modules) {
      const file = moduleDestination(module.name);
      makeDirectories(file, "/modules", directories, "make_module_directory");
      loaded.push(file);
      writeChunks("write_module_file_chunk", file, module.bytes);
    }
    const runFunction = project ? "run_lua_project" : "run_lua";
    const status = runtime.ccall(runFunction, "number", ["string"], [request.source]);
    const output = runtime.ccall("get_lua_output", "string", [], []);
    const error = runtime.ccall("get_lua_error", "string", [], []);
    send({ id, ok: status === 0, status, output, error });
  } catch (error) {
    send({ id, ok: false, status: null, output: "", error: describeError(error) });
  } finally {
    for (const file of projectFiles) {
      try {
        runtime.ccall("remove_project_file", "number", ["string"], [file]);
      } catch {}
    }
    for (const file of loaded) {
      try {
        runtime.ccall("remove_module_file", "number", ["string"], [file]);
      } catch {}
    }
  }
});

send({ ready: true });