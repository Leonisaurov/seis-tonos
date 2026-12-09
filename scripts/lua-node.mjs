import path from "node:path";
import { LuaExit } from "../src/luaExit.ts";
import { fromBytes, toBytes } from "../src/lexer.ts";

function luaString(value, index, functionName) {
  if (typeof value !== "string") {
    throw new TypeError(`bad argument #${index} to '${functionName}' (string expected)`);
  }
  return fromBytes(value);
}

function luaError(code, operation, file) {
  const error = new Error(`${code}: ${code === "ENOENT" ? "no such file or directory" : "operation failed"}, ${operation} '${file}'`);
  error.code = code;
  return error;
}

function installPathModule(host, implementation, name) {
  const api = host.newTable();
  api.rawset("sep", toBytes(implementation.sep));
  api.rawset("delimiter", toBytes(implementation.delimiter));

  const add = (method, callback) => api.rawset(method, host.fn(`${name}.${method}`, callback));
  add("basename", (args) => [toBytes(implementation.basename(
    luaString(args[0], 1, `${name}.basename`),
    args[1] === undefined || args[1] === null ? undefined : luaString(args[1], 2, `${name}.basename`),
  ))]);
  add("dirname", (args) => [toBytes(implementation.dirname(luaString(args[0], 1, `${name}.dirname`)))]);
  add("extname", (args) => [toBytes(implementation.extname(luaString(args[0], 1, `${name}.extname`)))]);
  add("isAbsolute", (args) => [implementation.isAbsolute(luaString(args[0], 1, `${name}.isAbsolute`))]);
  add("normalize", (args) => [toBytes(implementation.normalize(luaString(args[0], 1, `${name}.normalize`)))]);
  add("join", (args) => [toBytes(implementation.join(...args.map((value, index) => luaString(value, index + 1, `${name}.join`))))]);
  add("resolve", (args) => [toBytes(implementation.resolve(...args.map((value, index) => luaString(value, index + 1, `${name}.resolve`))))]);
  add("relative", (args) => [toBytes(implementation.relative(
    luaString(args[0], 1, `${name}.relative`),
    luaString(args[1], 2, `${name}.relative`),
  ))]);
  add("parse", (args) => {
    const parsed = implementation.parse(luaString(args[0], 1, `${name}.parse`));
    const result = host.newTable();
    for (const [key, value] of Object.entries(parsed)) result.rawset(key, toBytes(value));
    return [result];
  });
  add("format", (args) => {
    const value = args[0];
    if (!value || typeof value.rawget !== "function") {
      throw new TypeError(`bad argument #1 to '${name}.format' (table expected)`);
    }
    const parsed = {};
    for (const key of ["root", "dir", "base", "ext", "name"]) {
      const field = value.rawget(key);
      if (field !== null && field !== undefined) parsed[key] = luaString(field, 1, `${name}.format`);
    }
    return [toBytes(implementation.format(parsed))];
  });
  return api;
}

export function installNodeCompat(host, { scriptName, args, cwd }) {
  const processApi = host.newTable();
  const environment = host.newTable();
  for (const [key, value] of Object.entries(host.env)) {
    if (value !== undefined) environment.rawset(key, toBytes(value));
  }
  processApi.rawset("env", environment);
  processApi.rawset("execPath", toBytes(process.execPath));
  processApi.rawset("platform", toBytes(process.platform));
  processApi.rawset("version", toBytes(process.version));
  processApi.rawset("exitCode", 0n);

  const argv = host.newTable();
  argv.rawset(0n, toBytes(process.execPath));
  argv.rawset(1n, toBytes(scriptName));
  for (let index = 0; index < args.length; index++) {
    argv.rawset(BigInt(index + 2), toBytes(args[index]));
  }
  processApi.rawset("argv", argv);
  processApi.rawset("cwd", host.fn("process.cwd", () => [toBytes(cwd)]));
  processApi.rawset("exit", host.fn("process.exit", (values) => {
    const value = values[0] ?? 0n;
    const code = typeof value === "bigint" ? Number(value) : value;
    if (typeof code !== "number" || !Number.isSafeInteger(code)) {
      throw new TypeError("process.exit(code) requiere un entero seguro");
    }
    throw new LuaExit(code);
  }));
  host.globals.rawset("process", processApi);

  const pathApi = installPathModule(host, path, "node:path");
  pathApi.rawset("posix", pathApi);
  const fsApi = host.newTable();
  const addFs = (name, callback) => fsApi.rawset(name, host.fn(`node:fs.${name}`, callback));
  addFs("readFileSync", (values) => {
    const file = luaString(values[0], 1, "readFileSync");
    const contents = host.readFile(file);
    if (contents === null) throw luaError("ENOENT", "open", file);
    return [contents];
  });
  addFs("writeFileSync", (values) => {
    const file = luaString(values[0], 1, "writeFileSync");
    const contents = luaString(values[1], 2, "writeFileSync");
    if (!host.writeFile(file, contents)) throw luaError("EACCES", "open", file);
    return [];
  });
  addFs("existsSync", (values) => [host.readFile(luaString(values[0], 1, "existsSync")) !== null]);
  addFs("unlinkSync", (values) => {
    const file = luaString(values[0], 1, "unlinkSync");
    if (!host.removeFile(file)) throw luaError("ENOENT", "unlink", file);
    return [];
  });
  addFs("renameSync", (values) => {
    const from = luaString(values[0], 1, "renameSync");
    const to = luaString(values[1], 2, "renameSync");
    if (!host.renameFile(from, to)) throw luaError("ENOENT", "rename", from);
    return [];
  });

  const preload = host.globals.rawget("package").rawget("preload");
  const preloadValue = (name, value) => preload.rawset(name, host.fn(`require.${name}`, () => [value]));
  preloadValue("node:process", processApi);
  preloadValue("process", processApi);
  preloadValue("node:path", pathApi);
  preloadValue("path", pathApi);
  preloadValue("node:fs", fsApi);
  preloadValue("fs", fsApi);
  return processApi;
}