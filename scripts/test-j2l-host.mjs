/** Differential host scheduler contract tests; only deterministic fake network, no external HTTP. */
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";
import { parseJs } from "../src/jsParser.ts";
import { traducir } from "../src/jsToLua.ts";
import { Interpreter } from "../src/interpServer.ts";
import { fromBytes } from "../src/lexer.ts";
const base = path.resolve(import.meta.dirname, "..");
const LUA_BIN = process.env.LUA_BIN || `${process.env.HOME}/.cache/lua/lua-5.4.7/src/lua`;
const lua = fs.readFileSync(path.join(base,"lua/jsrt.lua"),"utf8");
const asyncLua = fs.readFileSync(path.join(base,"lua/jsrt-async.lua"),"utf8");
const driver = "local fila, check, timers, now, seq = {}, {}, {}, 0, 0\nfunction __hostTimer(fn, ms, again)\n  seq = seq + 1\n  timers[seq] = { f = fn, t = now + math.max(1, ms), ms = math.max(1, ms), again = again }\n  return seq\nend\nlocal function clear(id) timers[id] = nil end\nlocal function queue(fn) fila[#fila+1] = fn end\nJ.installAsyncHost({\n  enqueue = queue, afterCheckpoint = function(fn) check[#check+1] = fn end,\n  timer = __hostTimer, clear = clear,\n  request = function(url, options, settle)\n    return __hostTimer(function()\n      if url == \"/broken\" then settle(false,\"network failure\")\n      elseif url == \"/json\" then settle(true,{status=200,ok=true,url=url,body='{\"answer\":42}'})\n      elseif url == \"/invalid\" then settle(true,{status=200,ok=true,url=url,body='{'})\n      else settle(true,{status=404,ok=false,url=url,body=\"missing\"}) end\n    end, 3, false)\n  end,\n  cancelRequest = clear,\n})\nfunction __runHost()\n  local function checkpoint()\n    while #fila > 0 do local f = table.remove(fila,1); f() end\n    local callbacks = check; check = {}\n    for _, f in ipairs(callbacks) do f() end\n  end\n  checkpoint()\n  local count = 0\n  while next(timers) do\n    local id, earliest\n    for i, t in pairs(timers) do\n      if not earliest or t.t < earliest.t or (t.t == earliest.t and i < id) then id, earliest = i, t end\n    end\n    count = count + 1; assert(count <= 1000, \"test driver timer never ended\")\n    now = earliest.t\n    if earliest.again then earliest.t = now + earliest.ms else timers[id] = nil end\n    earliest.f()\n    checkpoint()\n  end\nend\n";
const mock = "globalThis.fetch = url => new Promise((resolve,reject) => setTimeout(() => {\n if(url === \"/broken\"){reject(new TypeError(\"network failure\"));return}\n const data = url === \"/json\" ? '{\"answer\":42}' : url === \"/invalid\" ? '{' : \"missing\";\n let used=false;\n resolve({status:url === \"/missing\" ? 404 :200,ok:url !== \"/missing\", url, get bodyUsed(){return used},\n text(){if(used)return Promise.reject(new TypeError(\"body consumed\"));used=true;return Promise.resolve(data)},\n json(){if(used)return Promise.reject(new TypeError(\"body consumed\"));used=true;try{return Promise.resolve(JSON.parse(data))}catch(e){return Promise.reject(e)}}});\n},3));\n";
const cases = [
  {
    "nombre": "timer awaited pending and FIFO",
    "js": "console.log(\"start\"); async function go(){await new Promise(r=>setTimeout(r,5)); console.log(\"await timer\"); queueMicrotask(()=>console.log(\"after await\"));} go(); Promise.resolve().then(()=>console.log(\"promise\")); queueMicrotask(()=>console.log(\"micro\")); console.log(\"end\");"
  },
  {
    "nombre": "timer args and cancellation",
    "js": "const a=setTimeout((x,y)=>console.log(x,y),2,\"arg\",4); const b=setTimeout(()=>console.log(\"BAD\"),4); clearTimeout(b); queueMicrotask(()=>console.log(\"micro\"));"
  },
  {
    "nombre": "interval cancellation plus reactions",
    "js": "let n=0; let id=setInterval(()=>{n++;console.log(\"tick\",n); Promise.resolve().then(()=>console.log(\"micro\",n));if(n===3)clearInterval(id)},3);"
  },
  {
    "nombre": "alias timer",
    "js": "const later=setTimeout; later(()=>console.log(\"alias\"),3);"
  },
  {
    "nombre": "nested microtasks between timers",
    "js": "setTimeout(()=>{console.log(\"a\");Promise.resolve().then(()=>{console.log(\"p\");queueMicrotask(()=>console.log(\"nested\"))});queueMicrotask(()=>console.log(\"q\"))},1);setTimeout(()=>console.log(\"b\"),2);"
  },
  {
    "nombre": "fetch awaited JSON",
    "js": "async function go(){const r=await fetch(\"/json\");console.log(r.status,r.ok,r.bodyUsed);const x=await r.json();console.log(x.answer,r.bodyUsed);try{await r.text()}catch(e){console.log(\"consumed\")}} go(); console.log(\"sync\");"
  },
  {
    "nombre": "fetch HTTP error remains fulfilled",
    "js": "fetch(\"/missing\").then(async r=>{console.log(r.status,r.ok,await r.text())});"
  },
  {
    "nombre": "fetch network rejection",
    "js": "async function go(){try{await fetch(\"/broken\")}catch(e){console.log(\"caught\")}}go();queueMicrotask(()=>console.log(\"before\"));"
  },
  {
    "nombre": "fetch parse error",
    "js": "async function go(){try{const r=await fetch(\"/invalid\");await r.json()}catch(e){console.log(\"parse failed\")}}go();"
  }
];
const dir = fs.mkdtempSync(path.join(os.tmpdir(),"j2l-host-"));
function run(cmd,args) {
  const result = spawnSync(cmd,args,{encoding:"utf8",timeout:15000});
  if(result.error || result.status !== 0) throw Error(String(result.error ?? result.stderr));
  return result.stdout.trimEnd();
}
function check(luaProgram, expected) {
  const parts = [lua,asyncLua,driver,luaProgram,"__runHost()"];
  const paths = parts.map((src,i)=>{const f=path.join(dir,i+".lua");fs.writeFileSync(f,src);return f});
  const actual = run(LUA_BIN,["-e",paths.map(f=>"dofile("+JSON.stringify(f)+")").join(";")]);
  if(actual!==expected) throw Error("Lua output: "+JSON.stringify(actual)+" expected "+JSON.stringify(expected));
  const I = new Interpreter();
  I.maxSteps=40_000_000; I.maxMillis=30_000;
  for(let i=0;i<parts.length;i++) I.loadChunk(parts[i],paths[i]);
  const ast = fromBytes(I.out.join("")).trimEnd();
  if(ast!==expected) throw Error("AST output: "+JSON.stringify(ast)+" expected "+JSON.stringify(expected));
}
try {
  for(const c of cases) {
    const t=traducir(parseJs(c.js),{hostAsync:true});
    if(!t.requiereAsync || !t.requiereHostAsync) throw Error("missing host requirement: "+c.nombre);
    check(t.lua,run(process.execPath,["-e",mock+c.js]));
    console.log("  ✓ "+c.nombre);
  }
  // Dispose must cancel timers and requests; queued reactions are inert.
  const teardown=traducir(parseJs('setTimeout(()=>console.log("late"),1);setInterval(()=>console.log("late"),2);fetch("/json").then(()=>console.log("late"));queueMicrotask(()=>console.log("late"));'),{hostAsync:true});
  check(teardown.lua+"\nJ.disposeAsyncHost()","");
  console.log("  ✓ cancellation/teardown");
  const shadow=traducir(parseJs('function f(){const setTimeout=()=>42;console.log(setTimeout())}f()'));
  if(shadow.requiereAsync || shadow.requiereHostAsync) throw Error("shadowed timer selected host");
  for(const text of ['setTimeout(()=>{},1)', 'const t=setTimeout;', 'fetch("/json")']){
    let rejected=false;
    try { traducir(parseJs(text)); } catch(e){rejected=/event loop externo/.test(e.message);}
    if(!rejected) throw Error("hostless case did not reject: "+text);
  }
  console.log("  ✓ hostless fail-closed and local shadow");
  console.log(`${cases.length} cases matched Node / official Lua / AST plus teardown and contract guards`);
} finally { fs.rmSync(dir,{recursive:true,force:true}); }
