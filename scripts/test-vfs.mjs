import assert from "node:assert/strict";
import { Interpreter } from "../src/interpServer.ts";
import { Interpreter as BrowserInterpreter } from "../src/interp.ts";
import { LuaHost, fetchLuaFiles } from "../src/luaHost.ts";
import { fromBytes, toBytes } from "../src/lexer.ts";
import { transpile } from "../src/emit.ts";

const browserTaskHost = new BrowserInterpreter({}, true);
const [syncBrowserCallback] = browserTaskHost.loadChunk(
  `local marker = "task.await"; return function() return marker end`,
  "browser-sync-callback-test",
);
assert.equal(syncBrowserCallback.taskable, false);
assert.equal(browserTaskHost.dispatchCallback(syncBrowserCallback, []), null);
const [shadowBrowserCallback] = browserTaskHost.loadChunk(
  `return function() local task = {await = function() return 42 end}; return task.await() end`,
  "browser-shadow-callback-test",
);
assert.equal(shadowBrowserCallback.taskable, false);
assert.equal(browserTaskHost.dispatchCallback(shadowBrowserCallback, []), null);

const browserAwaitHost = new BrowserInterpreter({}, true);
let resolveBrowserFuture;
browserAwaitHost.globals.rawset("future", browserAwaitHost.createFuture(new Promise((resolve) => {
  resolveBrowserFuture = resolve;
})));
const [awaitBrowserCallback] = browserAwaitHost.loadChunk(
  `return function() return task.await(future) end`,
  "browser-await-callback-test",
);
const browserTask = browserAwaitHost.dispatchCallback(awaitBrowserCallback, []);
assert.ok(browserTask && browserAwaitHost.isTaskHandle(browserTask));
resolveBrowserFuture([42n]);
await new Promise((resolve) => setImmediate(resolve));
assert.equal(browserAwaitHost.taskStatus(browserTask)[0], "completed");
assert.deepEqual(browserAwaitHost.taskResult(browserTask), [42n]);

const aliasAwaitHost = new BrowserInterpreter({}, true);
let resolveAliasFuture;
aliasAwaitHost.globals.rawset("future", aliasAwaitHost.createFuture(new Promise((resolve) => {
  resolveAliasFuture = resolve;
})));
const [aliasAwaitCallback] = aliasAwaitHost.loadChunk(
  `local esperar = task.await; return function() return esperar(future) end`,
  "browser-await-alias-test",
);
assert.equal(aliasAwaitCallback.taskable, true);
const aliasTask = aliasAwaitHost.dispatchCallback(aliasAwaitCallback, []);
assert.ok(aliasTask && aliasAwaitHost.isTaskHandle(aliasTask));
resolveAliasFuture([43n]);
await new Promise((resolve) => setImmediate(resolve));
assert.equal(aliasAwaitHost.taskStatus(aliasTask)[0], "completed");
assert.deepEqual(aliasAwaitHost.taskResult(aliasTask), [43n]);

const helperAwaitHost = new BrowserInterpreter({}, true);
let resolveHelperFuture;
helperAwaitHost.globals.rawset("future", helperAwaitHost.createFuture(new Promise((resolve) => {
  resolveHelperFuture = resolve;
})));
const [helperAwaitCallback] = helperAwaitHost.loadChunk(
  `local function esperar() return task.await(future) end; return function() return esperar() end`,
  "browser-await-helper-test",
);
assert.equal(helperAwaitCallback.taskable, true);
const helperTask = helperAwaitHost.dispatchCallback(helperAwaitCallback, []);
assert.ok(helperTask && helperAwaitHost.isTaskHandle(helperTask));
resolveHelperFuture([44n]);
await new Promise((resolve) => setImmediate(resolve));
assert.equal(helperAwaitHost.taskStatus(helperTask)[0], "completed");
assert.deepEqual(helperAwaitHost.taskResult(helperTask), [44n]);

const branchHost = new BrowserInterpreter({}, true);
branchHost.globals.rawset("branchRan", false);
const [branchCallback] = branchHost.loadChunk(
  `local function maybeWait() if false then task.await(nil) end; branchRan = true end; return function() maybeWait() end`,
  "browser-sync-await-branch-test",
);
assert.equal(branchCallback.taskable, true);
const branchTask = branchHost.dispatchCallback(branchCallback, []);
assert.ok(branchTask && branchHost.isTaskHandle(branchTask));
assert.equal(branchHost.taskStatus(branchTask)[0], "completed");
assert.equal(branchHost.globals.rawget("branchRan"), true);

const localAliasHost = new BrowserInterpreter({}, true);
let resolveLocalAliasFuture;
localAliasHost.globals.rawset("future", localAliasHost.createFuture(new Promise((resolve) => {
  resolveLocalAliasFuture = resolve;
})));
const [localAliasCallback] = localAliasHost.loadChunk(
  `return function() local esperar = task.await; return esperar(future) end`,
  "browser-local-await-alias-test",
);
assert.equal(localAliasCallback.taskable, true);
const localAliasTask = localAliasHost.dispatchCallback(localAliasCallback, []);
assert.ok(localAliasTask && localAliasHost.isTaskHandle(localAliasTask));
resolveLocalAliasFuture([45n]);
await new Promise((resolve) => setImmediate(resolve));
assert.equal(localAliasHost.taskStatus(localAliasTask)[0], "completed");
assert.deepEqual(localAliasHost.taskResult(localAliasTask), [45n]);

const [yieldBrowserCallback] = browserTaskHost.loadChunk(
  `return function() coroutine.yield() end`,
  "browser-yield-callback-test",
);
assert.equal(yieldBrowserCallback.taskable, false);

const inheritedEnvHost = new BrowserInterpreter({}, true);
inheritedEnvHost.env = Object.assign(Object.create({ inherited: "oculto" }), { propia: "visible" });
const [envPropertiesAreOwn] = inheritedEnvHost.loadChunk(
  `return os.getenv("inherited") == nil and os.getenv("constructor") == nil and os.getenv("toString") == nil and os.getenv("__proto__") == nil and os.getenv("propia") == "visible"`,
  "browser-getenv-own-properties-test",
);
assert.equal(envPropertiesAreOwn, true);

const browserYieldHost = new BrowserInterpreter({}, true);
const [browserIndexYield] = browserYieldHost.loadChunk(
  `local t=setmetatable({}, {__index=function(_, k) local r=coroutine.yield("index", k); return "ret:"..r end}); local co=coroutine.create(function() return t.value end); local ok,event,key=coroutine.resume(co); local done,value=coroutine.resume(co,"ok"); return ok and event=="index" and key=="value" and done and value=="ret:ok"`,
  "browser-index-yield-test",
);
assert.equal(browserIndexYield, true);

const browserNewIndexYield = new BrowserInterpreter({}, true);
const [browserNewIndexResult] = browserNewIndexYield.loadChunk(
  `local t=setmetatable({}, {__newindex=function(self,k,v) local r=coroutine.yield("newindex",k,v); rawset(self,k,r) end}); local co=coroutine.create(function() t.value=7; return rawget(t,"value") end); local ok,event,key,value=coroutine.resume(co); local done,result=coroutine.resume(co,42); return ok and event=="newindex" and key=="value" and value==7 and done and result==42`,
  "browser-newindex-yield-test",
);
assert.equal(browserNewIndexResult, true);

const [browserLoadRejectsGoto] = browserYieldHost.loadChunk(
  `local fn,err=load("goto fin local x=1 ::fin:: return x"); return fn==nil and type(err)=="string"`,
  "browser-load-invalid-goto-test",
);
assert.equal(browserLoadRejectsGoto, true);

const [browserLoadRejectsRepeatGoto] = browserYieldHost.loadChunk(
  `local fn,err=load("repeat goto fin local x=1 ::fin:: until x==nil"); return fn==nil and type(err)=="string" and err:find("enters local 'x'",1,true)~=nil`,
  "browser-load-repeat-goto-test",
);
assert.equal(browserLoadRejectsRepeatGoto, true);

const [browserLoadAcceptsTerminalGoto] = browserYieldHost.loadChunk(
  `local fn,err=load("repeat goto fin until true; local x=1; ::fin::"); if not fn then return false end; return pcall(fn)`,
  "browser-load-terminal-goto-test",
);
assert.equal(browserLoadAcceptsTerminalGoto, true);

const [browserLoadRejectsDuplicateLabel] = browserYieldHost.loadChunk(
  `local fn,err=load("::a:: ::a::"); return fn==nil and type(err)=="string" and err:find("duplicate label 'a'",1,true)~=nil`,
  "browser-load-duplicate-label-test",
);
assert.equal(browserLoadRejectsDuplicateLabel, true);

const [browserLoadRejectsNestedDuplicateLabel] = browserYieldHost.loadChunk(
  `local fn,err=load("::a:: do ::a:: end"); return fn==nil and type(err)=="string" and err:find("duplicate label 'a'",1,true)~=nil`,
  "browser-load-nested-duplicate-label-test",
);
assert.equal(browserLoadRejectsNestedDuplicateLabel, true);

const [browserLoadAcceptsSiblingLabels] = browserYieldHost.loadChunk(
  `local fn,err=load("do ::a:: end; do ::a:: end"); if not fn then return false end; return pcall(fn)`,
  "browser-load-sibling-label-test",
);
assert.equal(browserLoadAcceptsSiblingLabels, true);

const [browserLoadAllowsFunctionLabelReuse] = browserYieldHost.loadChunk(
  `local fn,err=load("::a:: local f=function() ::a:: end return f()"); if not fn then return false end; return pcall(fn)`,
  "browser-load-function-label-reuse-test",
);
assert.equal(browserLoadAllowsFunctionLabelReuse, true);

const backing = new Map([["docs/hello.txt", "hola desde VFS"]]);
const vfs = {
  readFile: (path) => backing.get(path) ?? null,
  writeFile: (path, contents) => backing.set(path, contents),
  removeFile: (path) => backing.delete(path),
  renameFile: (oldPath, newPath) => {
    const contents = backing.get(oldPath);
    if (contents === undefined) return false;
    backing.set(newPath, contents);
    backing.delete(oldPath);
    return true;
  },
};
const source = `local f=assert(io.open("docs/./hello.txt","r"))
print(f:read("*a"))
f:close()
local g=assert(io.open("docs/out.txt","w"))
g:write("guardado")
g:close()
assert(os.rename("docs/out.txt","docs/result.txt"))
assert(os.remove("docs/result.txt"))
print(io.open("../outside.txt","r")==nil)`;

const interpreted = new Interpreter({ vfs });
interpreted.loadChunk(source, "vfs-test");
assert.equal(fromBytes(interpreted.out.join("")), "hola desde VFS\ntrue\n");
assert.equal(backing.has("docs/result.txt"), false);

const compiledSource = transpile(source, { chunkName: "vfs-test" });
const module = await import(`data:text/javascript;base64,${Buffer.from(compiledSource).toString("base64")}`);
const compiled = new LuaHost({ vfs });
module.main(compiled, []);
assert.equal(fromBytes(compiled.out.join("")), "hola desde VFS\ntrue\n");

const loadedPaths = [];
const loader = (path) => {
  loadedPaths.push(path);
  return path === "docs/readme.txt" ? "read by loader" : null;
};
const loaderSource = `local f=assert(io.open("docs/./readme.txt","r"))
print(f:read("*a"))
f:close()`;
const interpretedLoader = new Interpreter({ loader });
interpretedLoader.loadChunk(loaderSource, "loader-test");
assert.equal(fromBytes(interpretedLoader.out.join("")), "read by loader\n");

const compiledLoader = new LuaHost({ loader });
const loaderModule = await import(`data:text/javascript;base64,${Buffer.from(
  transpile(loaderSource, { chunkName: "loader-test" }),
).toString("base64")}`);
loaderModule.main(compiledLoader, []);
assert.equal(fromBytes(compiledLoader.out.join("")), "read by loader\n");
assert.deepEqual(loadedPaths, ["docs/readme.txt", "docs/readme.txt"]);

const preferred = new LuaHost({ files: { "docs/readme.txt": "desde memoria" }, loader });
assert.equal(preferred.readFile("docs/readme.txt"), "desde memoria");

const userdataSource = `local mt={__name="caja",__tostring=function() return "caja" end,__index={respuesta=42},__len=function() return 7 end}
debug.setmetatable(u,mt)
debug.setuservalue(u,"primero",1)
debug.setuservalue(u,"segundo",2)
print(type(u),tostring(u),u.respuesta,#u,debug.getuservalue(u,1),debug.getuservalue(u,2))`;
const userdataInterpreted = new Interpreter();
userdataInterpreted.globals.rawset("u", userdataInterpreted.newUserdata({ nodo: true }, 2));
userdataInterpreted.loadChunk(userdataSource, "userdata-test");
assert.equal(fromBytes(userdataInterpreted.out.join("")), "userdata\tcaja\t42\t7\tprimero\tsegundo\n");

const userdataCompiled = new LuaHost();
userdataCompiled.globals.rawset("u", userdataCompiled.newUserdata({ nodo: true }, 2));
const userdataModule = await import(`data:text/javascript;base64,${Buffer.from(
  transpile(userdataSource, { chunkName: "userdata-test" }),
).toString("base64")}`);
userdataModule.main(userdataCompiled, []);
assert.equal(fromBytes(userdataCompiled.out.join("")), "userdata\tcaja\t42\t7\tprimero\tsegundo\n");

const userdataMetaSource = `local store={}
local mt={__index=function(_,k) if k=="especial" then return 13 end end,
  __newindex=function(_,k,v) store[k]=v end,
  __call=function(_,n) return n+1 end,
  __eq=function() return true end}
debug.setmetatable(u,mt)
debug.setmetatable(v,mt)
u.valor=9
print(u(4),u.especial,store.valor,u==v)`;
for (const host of [new Interpreter(), new LuaHost()]) {
  host.globals.rawset("u", host.newUserdata({}));
  host.globals.rawset("v", host.newUserdata({}));
  if (host instanceof Interpreter) {
    host.loadChunk(userdataMetaSource, "userdata-metamethod-test");
  } else {
    const metaModule = await import(`data:text/javascript;base64,${Buffer.from(
      transpile(userdataMetaSource, { chunkName: "userdata-metamethod-test" }),
    ).toString("base64")}`);
    metaModule.main(host, []);
  }
  assert.equal(fromBytes(host.out.join("")), "5\t13\t9\ttrue\n");
}

const userdataEqSource = `debug.setmetatable(u,{__eq=function() return true end})
debug.setmetatable(v,{__eq=function() return true end})
local different=u==v
local same=function() return true end
debug.setmetatable(u,{__eq=same})
debug.setmetatable(v,{__eq=same})
print(different,u==v)`;
for (const host of [new Interpreter(), new LuaHost()]) {
  host.globals.rawset("u", host.newUserdata({}));
  host.globals.rawset("v", host.newUserdata({}));
  if (host instanceof Interpreter) {
    host.loadChunk(userdataEqSource, "userdata-equality-test");
  } else {
    const eqModule = await import(`data:text/javascript;base64,${Buffer.from(
      transpile(userdataEqSource, { chunkName: "userdata-equality-test" }),
    ).toString("base64")}`);
    eqModule.main(host, []);
  }
  assert.equal(fromBytes(host.out.join("")), "true\ttrue\n");
}

const lenSource = `debug.setmetatable(u,{__len=function() return "longitud" end})
print(#u)`;
for (const host of [
  new Interpreter(),
  new LuaHost(),
]) {
  host.globals.rawset("u", host.newUserdata({}))
  if (host instanceof Interpreter) {
    host.loadChunk(lenSource, "userdata-length-test");
  } else {
    const lenModule = await import(`data:text/javascript;base64,${Buffer.from(
      transpile(lenSource, { chunkName: "userdata-length-test" }),
    ).toString("base64")}`);
    lenModule.main(host, []);
  }
  assert.equal(fromBytes(host.out.join("")), "longitud\n");
}

const emitted = [];
const consoleHost = new LuaHost({ console: { write: (text, stream) => emitted.push([stream, text]) } });
const consoleModule = await import(`data:text/javascript;base64,${Buffer.from(
  transpile('print("desde lua"); io.stderr:write("aviso")', { chunkName: "console-test" }),
).toString("base64")}`);
consoleModule.main(consoleHost, []);
assert.deepEqual(emitted, [["stdout", "desde lua\n"], ["stderr", "aviso"]]);

const stdinSource = `print(io.read("*l"))`;
for (const host of [
  new Interpreter({ console: { write: () => {}, readLine: () => "entrada" } }),
  new LuaHost({ console: { write: () => {}, readLine: () => "entrada" } }),
]) {
  if (host instanceof Interpreter) {
    host.loadChunk(stdinSource, "stdin-test");
  } else {
    const stdinModule = await import(`data:text/javascript;base64,${Buffer.from(
      transpile(stdinSource, { chunkName: "stdin-test" }),
    ).toString("base64")}`);
    stdinModule.main(host, []);
  }
  assert.equal(fromBytes(host.out.join("")), "entrada\n");
}

const remoteRequests = [];
const lazy = new LuaHost({
  files: { "mods/local.lua": "memoria" },
  remote: {
    baseUrl: "https://assets.example.test/lua/",
    fetcher: async (url, init) => {
      remoteRequests.push([url.href, init]);
      return { ok: true, status: 200, url: url.href, text: async () => "remoto" };
    },
  },
});
assert.equal(lazy.readFile("mods/remote.txt"), null);
assert.deepEqual(remoteRequests, []);
assert.equal(await lazy.readFileAsync("mods/remote.txt"), "remoto");
assert.equal(await lazy.readFileAsync("mods/remote.txt"), "remoto");
assert.equal(remoteRequests.length, 1);
assert.equal(await lazy.readFileAsync("mods/local.lua"), "memoria");
assert.equal(remoteRequests.length, 1);

let resolveRace;
const racingHost = new LuaHost({
  asyncLoader: () => new Promise((resolve) => { resolveRace = resolve; }),
  remote: {
    baseUrl: "https://assets.example.test/lua/",
    fetcher: async () => { throw new Error("no debe hacer fetch tras una escritura local"); },
  },
});
const racingRead = racingHost.readFileAsync("race.txt");
racingHost.writeFile("race.txt", "contenido local nuevo");
resolveRace(null);
assert.equal(await racingRead, "contenido local nuevo");

let resolveDeleted;
const deletingHost = new LuaHost({
  asyncLoader: () => new Promise((resolve) => { resolveDeleted = resolve; }),
  remote: {
    baseUrl: "https://assets.example.test/lua/",
    fetcher: async () => { throw new Error("no debe hacer fetch tras borrar el archivo"); },
  },
});
const deletingRead = deletingHost.readFileAsync("deleted.txt");
deletingHost.writeFile("deleted.txt", "borrar antes de resolver");
assert.equal(deletingHost.removeFile("deleted.txt"), true);
resolveDeleted(null);
assert.equal(await deletingRead, null);

const asyncOutput = [];
const asyncIo = new LuaHost({
  console: { write: (text, stream) => asyncOutput.push([stream, text]) },
  remote: {
    baseUrl: "https://assets.example.test/lua/",
    fetcher: async (url) => ({
      ok: true,
      status: 200,
      url: url.href,
      text: async () => "lectura diferida",
    }),
  },
});
const asyncSource = `io.openAsync("docs/remote.txt", "r", function(f, err)
  assert(f, err)
  print(f:read("*a"))
  f:close()
end)`;
const asyncModule = await import(`data:text/javascript;base64,${Buffer.from(
  transpile(asyncSource, { chunkName: "async-io-test" }),
).toString("base64")}`);
asyncModule.main(asyncIo, []);
await asyncIo.pendingFiles;
assert.equal(fromBytes(asyncIo.out.join("")), "lectura diferida\n");

const appendOptions = {
  remote: {
    baseUrl: "https://assets.example.test/lua/",
    fetcher: async (url) => ({
      ok: true,
      status: 200,
      url: url.href,
      text: async () => "base",
    }),
  },
};
const appendSource = `io.openAsync("append.txt", "a", function(file, err)
  assert(file, err)
  file:write("+")
  file:close()
  local result=assert(io.open("append.txt", "r"))
  print(result:read("*a"))
end)`;
for (const compiled of [false, true]) {
  const appendIo = compiled ? new LuaHost(appendOptions) : new Interpreter(appendOptions);
  if (compiled) {
    const appendModule = await import(`data:text/javascript;base64,${Buffer.from(
      transpile(appendSource, { chunkName: "async-append-test" }),
    ).toString("base64")}`);
    appendModule.main(appendIo, []);
  } else {
    appendIo.loadChunk(appendSource, "async-append-test");
  }
  await appendIo.pendingFiles;
  assert.equal(fromBytes(appendIo.out.join("")), "base+\n");
}

const utf8Options = {
  remote: {
    baseUrl: "https://assets.example.test/lua/",
    fetcher: async (url) => ({
      ok: true,
      status: 200,
      url: url.href,
      text: async () => "ñ🌱",
    }),
  },
};
const utf8Source = `io.openAsync("utf8.txt", "r", function(file, err)
  assert(file, err)
  print(#file:read("*a"))
end)`;
for (const compiled of [false, true]) {
  const utf8Io = compiled ? new LuaHost(utf8Options) : new Interpreter(utf8Options);
  if (compiled) {
    const utf8Module = await import(`data:text/javascript;base64,${Buffer.from(
      transpile(utf8Source, { chunkName: "async-utf8-test" }),
    ).toString("base64")}`);
    utf8Module.main(utf8Io, []);
  } else {
    utf8Io.loadChunk(utf8Source, "async-utf8-test");
  }
  await utf8Io.pendingFiles;
  assert.equal(fromBytes(utf8Io.out.join("")), "6\n");
}

const asyncBudgetSource = `io.openAsync("slow.txt", "r", function(file, err)
  assert(file, err)
  print("callback tuvo presupuesto nuevo")
  file:close()
end)`;
for (const compiled of [false, true]) {
  let resolveSlow;
  const options = { asyncLoader: () => new Promise((resolve) => { resolveSlow = resolve; }) };
  const host = compiled ? new LuaHost(options) : new Interpreter(options);
  if (compiled) {
    const slowModule = await import(`data:text/javascript;base64,${Buffer.from(
      transpile(asyncBudgetSource, { chunkName: "async-budget-test" }),
    ).toString("base64")}`);
    slowModule.main(host, []);
  } else {
    host.loadChunk(asyncBudgetSource, "async-budget-test");
  }
  host.beginRun(0);
  await new Promise((resolve) => setTimeout(resolve, 5));
  resolveSlow("contenido");
  await host.pendingFiles;
  assert.equal(fromBytes(host.out.join("")), "callback tuvo presupuesto nuevo\n");
}

const throwingCallback = `callback_count=0
io.openAsync("callback.txt", "r", function()
  callback_count=callback_count+1
  error("error del callback")
end)`;
for (const compiled of [false, true]) {
  const host = compiled
    ? new LuaHost({ asyncLoader: async () => "contenido" })
    : new Interpreter({ asyncLoader: async () => "contenido" });
  if (compiled) {
    const callbackModule = await import(`data:text/javascript;base64,${Buffer.from(
      transpile(throwingCallback, { chunkName: "async-callback-error-test" }),
    ).toString("base64")}`);
    callbackModule.main(host, []);
  } else {
    host.loadChunk(throwingCallback, "async-callback-error-test");
  }
  await host.pendingFiles;
  assert.equal(host.globals.rawget("callback_count"), 1n);
  assert.equal(host.warnings.length, 1);
  assert.match(host.warnings[0], /error del callback/);
}

const debugLines = ["print('repl', 7)", "continue"];
const debugWrites = [];
const debugInterpreter = new Interpreter({
  console: {
    readLine: () => debugLines.shift() ?? null,
    write: (text, stream) => debugWrites.push([stream, text]),
  },
});
debugInterpreter.loadChunk("debug.debug()", "debug-test");
assert.equal(fromBytes(debugInterpreter.out.join("")), "repl\t7\n");
assert.deepEqual(debugWrites, [
  ["stderr", "Entering interactive mode (type 'continue' to resume).\n"],
  ["stdout", "repl\t7\n"],
]);

const requested = [];
const files = await fetchLuaFiles("https://assets.example.test/lua/", ["mods/main.lua"], async (url) => {
  requested.push(url.href);
  return { ok: true, status: 200, url: url.href, text: async () => "return 42" };
});
assert.deepEqual(requested, ["https://assets.example.test/lua/mods/main.lua"]);
assert.equal(files.get("mods/main.lua"), toBytes("return 42"));
const downloaded = new Interpreter({ files });
downloaded.loadChunk('print(dofile("mods/main.lua"))', "http-vfs-test");
assert.equal(fromBytes(downloaded.out.join("")), "42\n");
assert.equal(new LuaHost({ files }).readFile("mods/main.lua"), "return 42");
const utf8Files = await fetchLuaFiles("https://assets.example.test/lua/", ["utf8.txt"], async (url) => ({
  ok: true,
  status: 200,
  url: url.href,
  text: async () => "ñ🌱",
}));
assert.equal(utf8Files.get("utf8.txt"), toBytes("ñ🌱"));
await assert.rejects(
  fetchLuaFiles("https://assets.example.test/lua/", ["../../secret"]),
  /ruta VFS no válida/,
);
await assert.rejects(
  fetchLuaFiles("https://assets.example.test/lua/", ["main.lua"], async () => ({
    ok: true,
    status: 200,
    url: "https://elsewhere.example/redirected.lua",
    text: async () => "return 0",
  })),
  /salió de la raíz HTTP/,
);

const flushTasks = () => new Promise((resolve) => setTimeout(resolve, 0));
const loadTaskProgram = async (host, source, compiled, name) => {
  if (!compiled) {
    host.loadChunk(source, name);
    return "";
  }
  const translated = transpile(source, { chunkName: name });
  const taskModule = await import(`data:text/javascript;base64,${Buffer.from(translated).toString("base64")}`);
  taskModule.main(host, []);
  return translated;
};
const taskHost = new Interpreter();
let resolveTaskFuture;
const taskFuture = taskHost.createFuture(new Promise((resolve) => { resolveTaskFuture = resolve; }));
taskHost.globals.rawset("future", taskFuture);
taskHost.loadChunk(`task_handle=task.spawn(function()
  local value, extra=task.await(future)
  print("continuó",value,extra)
  return value, extra
end)`, "managed-task-test");
const taskHandle = taskHost.globals.rawget("task_handle");
assert.equal(taskHost.callAll(taskHost.globals.rawget("type"), [taskHandle])[0], "userdata");
assert.equal(taskHost.callAll(taskHost.globals.rawget("task").rawget("status"), [taskHandle])[0], "waiting");
assert.equal(taskHost.out.length, 0);
const stepsBeforeResume = taskHost.steps;
taskHost.beginRun(0);
resolveTaskFuture(["resuelto", 17n]);
await flushTasks();
assert.equal(fromBytes(taskHost.out.join("")), "continuó\tresuelto\t17\n");
assert.ok(taskHost.steps > stepsBeforeResume);
assert.equal(taskHost.callAll(taskHost.globals.rawget("task").rawget("status"), [taskHandle])[0], "completed");
assert.deepEqual(taskHost.callAll(taskHost.globals.rawget("task").rawget("result"), [taskHandle]), ["resuelto", 17n]);

const syncTaskHost = new Interpreter();
syncTaskHost.loadChunk("task_handle=task.spawn(function(value) return value+1 end, 41)", "managed-task-sync-test");
const syncTaskHandle = syncTaskHost.globals.rawget("task_handle");
assert.equal(syncTaskHost.callAll(syncTaskHost.globals.rawget("task").rawget("status"), [syncTaskHandle])[0], "completed");
assert.deepEqual(syncTaskHost.callAll(syncTaskHost.globals.rawget("task").rawget("result"), [syncTaskHandle]), [42n]);

const compiledTaskHost = new LuaHost();
let resolveCompiledTask;
const compiledFuture = compiledTaskHost.createFuture(new Promise((resolve) => { resolveCompiledTask = resolve; }));
const compiledTaskFn = compiledTaskHost.gfn("managed-task-compiled-test", function* () {
  return yield* compiledTaskHost.awaitFuture(compiledFuture);
});
const compiledTaskHandle = compiledTaskHost.spawnTask(compiledTaskFn);
assert.equal(compiledTaskHost.taskStatus(compiledTaskHandle)[0], "waiting");
resolveCompiledTask(["cliente", 23n]);
await flushTasks();
assert.equal(compiledTaskHost.taskStatus(compiledTaskHandle)[0], "completed");
assert.deepEqual(compiledTaskHost.taskResult(compiledTaskHandle), ["cliente", 23n]);

const transitiveAwaitSource = `local waitFor = _G.task["await"]
local function read() return waitFor(future) end
local function middle() return read() end
task_handle=task.spawn(function()
  local value, extra=middle()
  print(value,extra)
  return value,extra
end)`;
for (const compiled of [false, true]) {
  let resolve;
  const host = compiled ? new LuaHost() : new Interpreter();
  host.globals.rawset("future", host.createFuture(new Promise((done) => { resolve = done; })));
  const translated = await loadTaskProgram(host, transitiveAwaitSource, compiled, "transitive-await-test");
  if (compiled) assert.match(translated, /undefined, undefined, undefined, true/);
  const handle = host.globals.rawget("task_handle");
  assert.equal(host.taskStatus(handle)[0], "waiting");
  resolve(["anidado", 31n]);
  await flushTasks();
  assert.equal(fromBytes(host.out.join("")), "anidado\t31\n");
  assert.deepEqual(host.taskResult(handle), ["anidado", 31n]);
}

const protectedAwaitSource = `closed=0
task_handle=task.spawn(function()
  local resource <close> = setmetatable({}, {__close=function() closed=closed+1 end})
  local function protected()
    return pcall(function() task.await(future) end)
  end
  local ok, err=protected()
  print(ok,err)
end)`;
for (const compiled of [false, true]) {
  let reject;
  const host = compiled ? new LuaHost() : new Interpreter();
  host.globals.rawset("future", host.createFuture(new Promise((_resolve, fail) => { reject = fail; })));
  await loadTaskProgram(host, protectedAwaitSource, compiled, "protected-await-test");
  const handle = host.globals.rawget("task_handle");
  reject(new Error("error capturado"));
  await flushTasks();
  assert.equal(fromBytes(host.out.join("")), "false\terror capturado\n");
  assert.equal(host.globals.rawget("closed"), 1n);
  assert.equal(host.taskStatus(handle)[0], "completed");
}

const callbackHost = new LuaHost();
let resolveCallback;
callbackHost.globals.rawset("future", callbackHost.createFuture(new Promise((resolve) => { resolveCallback = resolve; })));
const callbackSource = `async_callback=function()
  local value=task.await(future)
  print("async callback",value)
end
sync_callback=function() print("sync callback") end`;
await loadTaskProgram(callbackHost, callbackSource, true, "callback-taskability-test");
const asyncCallback = callbackHost.globals.rawget("async_callback");
const syncCallback = callbackHost.globals.rawget("sync_callback");
assert.equal(asyncCallback.taskable, true);
assert.equal(syncCallback.taskable, undefined);
const callbackTask = callbackHost.dispatchCallback(asyncCallback, []);
assert.equal(callbackHost.taskStatus(callbackTask)[0], "waiting");
callbackHost.dispatchCallback(syncCallback, []);
assert.equal(fromBytes(callbackHost.out.join("")), "sync callback\n");
resolveCallback(["resumed"]);
await flushTasks();
assert.equal(fromBytes(callbackHost.out.join("")), "sync callback\nasync callback\tresumed\n");
assert.equal(callbackHost.taskStatus(callbackTask)[0], "completed");

const ioAwaitCallbackSource = `io.openAsync("awaitable.txt","r",function(file,err)
  assert(file,err)
  print("async file",task.await(future),file:read("*a"))
  file:close()
end)`;
for (const compiled of [false, true]) {
  let resolve;
  const host = compiled
    ? new LuaHost({ asyncLoader: async () => "contenido local" })
    : new Interpreter({ asyncLoader: async () => "contenido local" });
  host.globals.rawset("future", host.createFuture(new Promise((done) => { resolve = done; })));
  await loadTaskProgram(host, ioAwaitCallbackSource, compiled, "io-open-async-await-test");
  await host.pendingFiles;
  assert.equal(host.out.length, 0);
  resolve([toBytes("continuación")]);
  await flushTasks();
  assert.equal(fromBytes(host.out.join("")), "async file\tcontinuación\tcontenido local\n");
}

const ioAwaitFailureSource = `callback_count=0
io.openAsync("awaitable.txt","r",function(file,err)
  callback_count=callback_count+1
  task.await(future)
end)`;
for (const compiled of [false, true]) {
  let reject;
  const host = compiled
    ? new LuaHost({ asyncLoader: async () => "contenido" })
    : new Interpreter({ asyncLoader: async () => "contenido" });
  host.globals.rawset("future", host.createFuture(new Promise((_resolve, fail) => { reject = fail; })));
  await loadTaskProgram(host, ioAwaitFailureSource, compiled, "io-open-async-await-failure-test");
  await host.pendingFiles;
  reject(new Error("falló callback awaitable"));
  await flushTasks();
  assert.equal(host.globals.rawget("callback_count"), 1n);
  assert.equal(host.warnings.length, 1);
  assert.match(host.warnings[0], /falló callback awaitable/);
}

const ioFutureReadSource = `task_handle=task.spawn(function()
  local file, err=task.await(io.openAsync("future.txt","r"))
  assert(file,err)
  print(file:read("*a"))
  file:close()
end)`;
for (const compiled of [false, true]) {
  let resolve;
  const host = compiled
    ? new LuaHost({ asyncLoader: () => new Promise((done) => { resolve = done; }) })
    : new Interpreter({ asyncLoader: () => new Promise((done) => { resolve = done; }) });
  await loadTaskProgram(host, ioFutureReadSource, compiled, "io-open-async-future-test");
  await flushTasks();
  resolve("future contents");
  await host.pendingFiles;
  await flushTasks();
  assert.equal(fromBytes(host.out.join("")), "future contents\n");
}

const ioFutureMissingSource = `task_handle=task.spawn(function()
  local file, message, code=task.await(io.openAsync("missing.txt","r"))
  print(file,message,code)
end)`;
for (const compiled of [false, true]) {
  const host = compiled
    ? new LuaHost({ asyncLoader: async () => null })
    : new Interpreter({ asyncLoader: async () => null });
  await loadTaskProgram(host, ioFutureMissingSource, compiled, "io-open-async-missing-test");
  await host.pendingFiles;
  await flushTasks();
  assert.match(fromBytes(host.out.join("")), /^nil\tcannot open missing\.txt: No such file or directory\t2(?:\.0)?\n$/);
}

const ioFutureFailureSource = `task_handle=task.spawn(function()
  local ok,err=pcall(function() task.await(io.openAsync("remote.txt","r")) end)
  print(ok,err)
end)`;
for (const compiled of [false, true]) {
  const options = { asyncLoader: async () => { throw new Error("lectura remota falló"); } };
  const host = compiled ? new LuaHost(options) : new Interpreter(options);
  await loadTaskProgram(host, ioFutureFailureSource, compiled, "io-open-async-rejection-test");
  await host.pendingFiles;
  await flushTasks();
  assert.equal(fromBytes(host.out.join("")), "false\tlectura remota falló\n");
}

const outsideAwaitHost = new Interpreter();
outsideAwaitHost.globals.rawset("future", outsideAwaitHost.createFuture(new Promise(() => {})));
outsideAwaitHost.loadChunk(`local ok, err=pcall(function() task.await(future) end)
print(ok,err)`, "managed-task-outside-test");
assert.match(fromBytes(outsideAwaitHost.out.join("")), /^false\tmanaged-task-outside-test:1: task\.await must be called inside a managed task\n$/);

const sharedTaskHost = new Interpreter();
let resolveSharedFuture;
let sharedCancelCount = 0;
const sharedFuture = sharedTaskHost.createFuture(
  new Promise((resolve) => { resolveSharedFuture = resolve; }),
  () => { sharedCancelCount++; },
);
sharedTaskHost.globals.rawset("future", sharedFuture);
sharedTaskHost.loadChunk(`order=""
first=task.spawn(function() task.await(future); order=order.."a" end)
second=task.spawn(function() task.await(future); order=order.."b" end)`, "managed-task-shared-test");
const firstTaskHandle = sharedTaskHost.globals.rawget("first");
const secondTaskHandle = sharedTaskHost.globals.rawget("second");
assert.equal(sharedTaskHost.callAll(sharedTaskHost.globals.rawget("task").rawget("cancel"), [firstTaskHandle])[0], true);
assert.equal(sharedCancelCount, 0);
resolveSharedFuture([true]);
await flushTasks();
assert.equal(sharedTaskHost.globals.rawget("order"), "b");
assert.equal(sharedTaskHost.callAll(sharedTaskHost.globals.rawget("task").rawget("status"), [secondTaskHandle])[0], "completed");

const rejectedTaskHost = new Interpreter();
let rejectTaskFuture;
const rejectedFuture = rejectedTaskHost.createFuture(new Promise((_resolve, reject) => { rejectTaskFuture = reject; }));
rejectedTaskHost.globals.rawset("future", rejectedFuture);
rejectedTaskHost.loadChunk(`closed=0
task_handle=task.spawn(function()
  local resource <close> = setmetatable({}, {__close=function() closed=closed+1 end})
  local ok, err=pcall(function() task.await(future) end)
  print(ok,err)
end)`, "managed-task-rejection-test");
const rejectedTaskHandle = rejectedTaskHost.globals.rawget("task_handle");
rejectTaskFuture(new Error("fallo remoto"));
await flushTasks();
assert.equal(fromBytes(rejectedTaskHost.out.join("")), "false\tfallo remoto\n");
assert.equal(rejectedTaskHost.globals.rawget("closed"), 1n);
assert.equal(rejectedTaskHost.callAll(rejectedTaskHost.globals.rawget("task").rawget("status"), [rejectedTaskHandle])[0], "completed");

const failedTaskHost = new Interpreter();
let rejectUncaught;
const uncaughtFuture = failedTaskHost.createFuture(new Promise((_resolve, reject) => { rejectUncaught = reject; }));
failedTaskHost.globals.rawset("future", uncaughtFuture);
failedTaskHost.loadChunk(`closed=0
task_handle=task.spawn(function()
  local resource <close> = setmetatable({}, {__close=function() closed=closed+1 end})
  task.await(future)
end)`, "managed-task-unhandled-test");
const failedTaskHandle = failedTaskHost.globals.rawget("task_handle");
rejectUncaught("fallo sin capturar");
await flushTasks();
assert.equal(failedTaskHost.globals.rawget("closed"), 1n);
assert.equal(failedTaskHost.callAll(failedTaskHost.globals.rawget("task").rawget("status"), [failedTaskHandle])[0], "failed");
assert.equal(failedTaskHost.callAll(failedTaskHost.globals.rawget("task").rawget("status"), [failedTaskHandle])[1], "fallo sin capturar");

const coroutineResumeSource = `local co=coroutine.create(function()
  coroutine.yield("manual")
  return "terminó"
end)
local a,b=coroutine.resume(co)
local status=coroutine.status(co)
local c,d=coroutine.resume(co)
print(a,b,status,c,d,coroutine.status(co))`;
for (const compiled of [false, true]) {
  const host = compiled ? new LuaHost() : new Interpreter();
  await loadTaskProgram(host, coroutineResumeSource, compiled, "coroutine-resume-compat-test");
  assert.equal(fromBytes(host.out.join("")), "true\tmanual\tsuspended\ttrue\tterminó\tdead\n");
}

const unawaitedYieldSource = `task_handle=task.spawn(function() coroutine.yield("no es await") end)`;
for (const compiled of [false, true]) {
  const host = compiled ? new LuaHost() : new Interpreter();
  await loadTaskProgram(host, unawaitedYieldSource, compiled, "managed-task-yield-test");
  const status = host.taskStatus(host.globals.rawget("task_handle"));
  assert.equal(status[0], "failed");
  assert.match(fromBytes(status[1]), /outside task\.await/);
}

const cancellationSource = `closed=0
continued=false
task_handle=task.spawn(function()
  local resource <close> = setmetatable({}, {__close=function() closed=closed+1 end})
  task.await(future)
  continued=true
end)`;
for (const compiled of [false, true]) {
  let resolve;
  let cancellationCount = 0;
  const host = compiled ? new LuaHost() : new Interpreter();
  host.globals.rawset("future", host.createFuture(new Promise((done) => { resolve = done; }), () => { cancellationCount++; }));
  await loadTaskProgram(host, cancellationSource, compiled, "managed-task-cancel-test");
  const handle = host.globals.rawget("task_handle");
  assert.equal(host.callAll(host.globals.rawget("task").rawget("cancel"), [handle])[0], true);
  assert.equal(host.globals.rawget("closed"), 1n);
  assert.equal(host.taskStatus(handle)[0], "cancelled");
  assert.equal(cancellationCount, 1);
  resolve(["late"]);
  await flushTasks();
  assert.equal(host.globals.rawget("continued"), false);
  assert.equal(host.callAll(host.globals.rawget("task").rawget("cancel"), [handle])[0], false);
}

const resolutionRaceHost = new Interpreter();
let resolutionRaceCancelCount = 0;
resolutionRaceHost.globals.rawset("future", resolutionRaceHost.createFuture(Promise.resolve(["ya"]), () => {
  resolutionRaceCancelCount++;
}));
resolutionRaceHost.loadChunk(`continued=false
task_handle=task.spawn(function() task.await(future); continued=true end)`, "managed-task-resolution-race-test");
const resolutionRaceHandle = resolutionRaceHost.globals.rawget("task_handle");
assert.equal(resolutionRaceHost.callAll(resolutionRaceHost.globals.rawget("task").rawget("cancel"), [resolutionRaceHandle])[0], true);
await flushTasks();
assert.equal(resolutionRaceCancelCount, 1);
assert.equal(resolutionRaceHost.globals.rawget("continued"), false);

console.log("Fuentes sync/async, HTTP bajo demanda, consola y userdata: correcto");