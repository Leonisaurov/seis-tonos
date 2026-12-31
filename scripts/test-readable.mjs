import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { translateReadable } from "../src/readable.ts";
const lua = process.env.LUA_BIN || "lua5.4";
const version = spawnSync(lua, ["-v"], { encoding: "utf8" });
assert.equal(version.status, 0, "Official Lua 5.4 executable is required");
assert.match(version.stdout+version.stderr,/Lua 5\.4\./);
function execute(language, source) {
  const r=language==="lua" ? spawnSync(lua,["-"],{input:source,encoding:"utf8",timeout:5000}) :
    spawnSync(process.execPath,["--input-type=module","--eval",source],{encoding:"utf8",timeout:5000});
  assert.equal(r.status,0,`${language} execution failed:\n${source}\n${r.stderr}${r.error??""}`);
  return r.stdout;
}
const example="-- Buscaminas clásico: primera casilla segura, expansión y banderas.\nlocal rows,cols,mines = 8,8,10";
assert.deepEqual(translateReadable(example,"lua"),{
  ok:true,strategy:"readable",diagnostics:[],
  code:"// Buscaminas clásico: primera casilla segura, expansión y banderas.\nlet [rows, cols, mines] = [8, 8, 10];\n"
});
const luaCases=[
  example+"\nprint(rows,cols,mines)",
  'local a,b = 10,20\na,b=b,a\nprint(a,b)',
  'local n = 7\nlocal m = n*2-1\nprint(m, m%5)',
  'local a = true\nlocal b = false\nif a and not b then print("sí") else print("no") end',
  'local a = 2\nif a==2 then a=5 elseif a==3 then a=6 else a=7 end\nprint(a+1)',
  'local a={10,20,30}\nprint(a[1],a[3],#a)',
  'local a={rows=8, cols=8, title="Tablero"}\nprint(a.rows,a.cols,a["title"])',
  'local a <const> = 2\nlocal function f() local n=3 return a+n end\nprint(f(),f())',
  'for i=1,4 do\n  print(i)\nend\nfor i=4,1,-1 do print(i) end',
  'local t={10,20,30}\nfor i=1,3 do print(t[i]) end',
  'do\n local tmp = "hola"\n print(tmp .. "!")\nend',
  '-- first\nlocal a = 1 -- inline\n--[[second\npart]]\nprint("literal -- not comment",a)',
  'print("Unicode: áéí🌟", true, false)',
  'if false then print("not printed") else print("ok") end',
  'local a=1\nlocal b=2\nprint(a~=b, a==b, "a"<"z")',
  'local a={1,2,3}\nlocal b={label="mine",values=a}\nprint(b.values[2])',
  'local function idx() print("index evaluated") return 1 end\nlocal a = {9,10}\nprint(a[idx()])',
  'local function first() print("first") return 1 end\nlocal function second() print("second") return 2 end\nprint(first(),second())',
  'local function obj() print("object evaluated") return {7,8} end\nlocal function idx() print("index evaluated") return 1 end\nprint(obj()[idx()])',
  'local function flag() print("flag evaluated") return true end\nprint(false and flag(), true or flag(), true and flag())',
  'local function first() print("first") return 1 end\nlocal function second() print("second") return 2 end\nlocal a,b=first(),second()\na,b=second(),first()\nprint(a,b)',
  'local function start() print("start evaluated") return 1 end\nfor i=start(),3 do print(i) end',
  'local function arr() print("array evaluated") return {1,2} end\nprint(#arr())',
  'local function rec() print("record evaluated") return {n=1} end\nprint(rec().n)'
];
const jsCases=[
  '// simple\nlet [rows, cols, mines] = [8, 8, 10]; console.log(rows,cols,mines);',
  'let a=2, b=a+3; a+=b; console.log(a,b);',
  'let a=2; if(a===2){a=3;} else {a=4;} console.log(a);',
  'const yes=true, no=false; if(yes && !no){console.log("sí");}',
  'const a=[1,2,3]; console.log(a[0],a[2],a.length);',
  'const a={rows:8,cols:8,title:"Tablero"}; console.log(a.rows,a.cols,a["title"]);',
  'const n=2; const f=()=>n+1; console.log(f());',
  'const f=function(){ let n=2; n+=2; return n; }; console.log(f());',
  'for(let i=0;i<4;i++){console.log(i);}',
  'for(let i=4;i>0;i--){console.log(i);}',
  'const a=[10,20,30]; for(let i=0;i<3;i++){console.log(a[i]);}',
  '{ let t="hola"; console.log(t+"!"); }',
  '/* first\nsecond */\nconst a=1; // inline\nconsole.log("literal // not comment"); console.log(a);',
  'console.log("Unicode: áéí🌟"); console.log(true); console.log(false);',
  'console.log(2!==3);console.log("a"<"z");',
  'const a=[1,2,3];const b={label:"mine",values:a};console.log(b.values[1]);',
  'let a=2; ++a; a--; console.log(a%2);',
  'const idx=()=>{ console.log("index evaluated"); return 0; }; const a=[9,10]; console.log(a[idx()]);',
  'const first=()=>{console.log("first");return 1};const second=()=>{console.log("second");return 2};console.log(first(),second());',
  'const obj=()=>{console.log("object evaluated"); return [7,8]}; const idx=()=>{console.log("index evaluated");return 0}; console.log(obj()[idx()]);',
  'const flag=()=>{console.log("flag evaluated");return true}; console.log(false && flag(), true || flag(), true && flag());',
  'const first=()=>{console.log("first");return 1}; const second=()=>{console.log("second");return 2}; let [a,b]=[first(),second()]; console.log(a,b);',
  'const start=()=>{console.log("start evaluated");return 1}; for(let i=start();i<=3;i++){ console.log(i); }',
  'const arr=()=>{console.log("array evaluated");return [1,2]};console.log(arr().length);',
  'const rec=()=>{console.log("record evaluated");return {n:1}};console.log(rec().n);'
];
let count=0;
for (const [language,cases] of [["lua",luaCases],["javascript",jsCases]]) for(const source of cases) {
  const r=translateReadable(source,language);
  assert.equal(r.ok,true,`${language}: ${source}\n${JSON.stringify(r)}`);
  assert.doesNotMatch(r.code,/(?:\bH\.(?:tick|at|list)\b|\bJ\.(?:add|aplica|at)\b|__AuroraConvertedLuaRun)/);
  const a=execute(language,source), b=execute(language==="lua"?"javascript":"lua",r.code);
  assert.equal(b,a,`${language}: ${source}\nconverted:\n${r.code}`);count++;
}
const refusalCases=[
  ["lua","local n=9007199254740992","integer-precision"],
  ["lua","local n=9007199254740991; n=n+1","integer-precision"],
  ["lua","local x=1.5","integer-precision"],
  ["lua","local a=0; if a then print(a) end","truthiness"],
  ["lua","local x = nil","lua-expression"],
  ["lua","local a,b=1","multi-return"],
  ["lua","local a,b=f()","unknown-global"],
  ["lua","local a = {1,[4]=2}","table-shape"],
  ["lua","local a={1}; print(a[2])","index-bounds"],
  ["lua","local a={x=1}; a.x=2","mutation"],
  ["lua","local a={}; setmetatable(a,{})","unknown-global"],
  ["lua","local a=1; local function f() return a end; a=2; print(f())","mutable-closure"],
  ["lua","local function f(a) return a end","function-parameters"],
  ["lua","local a=0; local b=-1; print(a*b)","negative-zero"],
  ["lua","local x=2; print(x/2)","operator"],
  ["lua","local x=-1; print(x%2)","remainder"],
  ["lua","local x <close> = foo","to-be-closed"],
  ["lua","local x=2; for i=1,x do print(i) end","loop-range"],
  ["lua","local x=0; for i=1,2 do x=x+i end","loop-state"],
  ["lua","local el=document:getElementById('x')","lua-expression"],
  ["javascript","const x=null","js-expression"],
  ["javascript","const x=undefined","js-expression"],
  ["javascript","let x=0; if(x) console.log(x)","truthiness"],
  ["javascript","const a=[1,,3]","array-holes"],
  ["javascript","const a={__proto__:2}","prototype-metatable"],
  ["javascript","const a=[1]; console.log(a[2])","index-bounds"],
  ["javascript","let a=1; {let a=2;}","shadowing"],
  ["javascript","var a=1","hoisting"],
  ["javascript","let a=1; const f=()=>a; a=2; console.log(f())","mutable-closure"],
  ["javascript","const f=async()=>1;","function-shape"],
  ["javascript","const x=1n","js-expression"],
  ["javascript","const x=9007199254740991+1","integer-precision"],
  ["javascript","const x=-0","negative-zero"],
  ["javascript","console.log('%s',1)","console-format"],
  ["javascript","console.log(1 == '1')","loose-equality"],
  ["javascript","const x=document.querySelector('#x')","unknown-call"],
  ["javascript","const x=1; x=2","constant-write"],
  ["javascript","let a=1; console.log(a); fetch('/api')","unknown-global"]
];
for (const [language,source,code] of refusalCases) {
  const r=translateReadable(source,language);
  assert.equal(r.ok,false,`${language}: ${source}\n${JSON.stringify(r)}`);
  assert.equal(r.code,null);
  assert.equal(r.diagnostics[0].code,code,`${language}: ${source}: ${JSON.stringify(r)}`);
  assert.ok(r.diagnostics[0].line>=1);
}
const c=translateReadable(luaCases[11],"lua");
assert.match(c.code,/\/\/ first/);assert.match(c.code,/\/\/ inline/);assert.match(c.code,/\/\/ second\n\/\/ part/);
assert.equal((c.code.match(/not comment/g)||[]).length,1);
const j=translateReadable(jsCases[12],"javascript");
assert.match(j.code,/-- first\n-- second/);assert.match(j.code,/-- inline/);
assert.equal((j.code.match(/not comment/g)||[]).length,1);
console.log(`READABLE_DIFFERENTIAL_OK=${count}; REFUSALS_OK=${refusalCases.length}; exact user fixture and comment preservation OK`);

const aurora={profile:"aurora"};
const hostFixtures=[
 ["lua",'local node=document:getElementById("rune")\nif node~=nil then node.textContent="Grimorio";node:setAttribute("data-ready","yes");node.classList:add("selected") end',/document\.getElementById\("rune"\)/],
 ["javascript",'const node=document.getElementById("rune"); if(node!==null){node.textContent="Grimorio";node.setAttribute("data-ready","yes");node.classList.add("selected");}',/document:getElementById\("rune"\)/],
 ["lua",'local function get() print("once") return document:getElementById("run") end\nget():setAttribute("data-ready","yes")',/get\(\)\.setAttribute/],
 ["javascript",'const get=()=>{console.log("once");return document.getElementById("run")};get().setAttribute("data-ready","yes");',/get\(\):setAttribute/],
 ["lua",'local ctx=document:getElementById("canvas"):getContext("2d")\nctx.fillStyle="#123456";ctx:fillRect(0,0,16,16)',/ctx\.fillRect\(0, 0, 16, 16\)/],
 ["javascript",'const ctx=document.getElementById("canvas").getContext("2d");ctx.fillStyle="#123456";ctx.fillRect(0,0,16,16);',/ctx:fillRect\(0, 0, 16, 16\)/],
 ["lua",'local names={a="Estrella",b="Luna"}\nfor id,name in pairs(names) do document:getElementById(id):addEventListener("click",function() document:getElementById("message").textContent=name; print(name) end) end',/for \(const \[id, name\] of Object\.entries\(names\)\)/]
];
for(const [language,source,pattern] of hostFixtures){
 const r=translateReadable(source,language,aurora);
 assert.equal(r.ok,true,JSON.stringify(r));assert.match(r.code,pattern);assert.doesNotMatch(r.code,/\b[HJ]\.|__AuroraConverted/);
 const reverse=translateReadable(r.code,language==="lua"?"javascript":"lua",aurora);
 assert.equal(reverse.ok,true,JSON.stringify(reverse));
}
for(const [language,source] of [
 ["lua",'local obj={}; obj:run()'],["javascript",'const obj={};obj.run();'],
 ["lua",'local node=document:getElementById("x");node:setAttribute("onclick","bad")'],
 ["javascript",'const node=document.getElementById("x");node.setAttribute("onclick","bad");'],
 ["lua",'local node=document:getElementById("x");node:addEventListener("click",function(e) print(e) end)'],
 ["javascript",'const node=document.getElementById("x");node.addEventListener("click",async()=>{});'],
 ["lua",'local node=document:getElementById("x");local a={node}'],
 ["lua",'local node=document:getElementById("x");node=document:getElementById("y")'],
 ["lua",'local names={a="a",b="b"};for id,name in pairs(names) do print(id) end'],
 ["javascript",'const ctx=document.getElementById("x").getContext("webgl");'],
 ["javascript",'const ctx=document.getElementById("x").getContext("2d");ctx.fillRect("1",0,5,5);']
]){
 const r=translateReadable(source,language,aurora);assert.equal(r.ok,false,JSON.stringify(r));assert.equal(r.code,null);
}
console.log("READABLE_AURORA_TYPED_RECEIVERS_OK",hostFixtures.length,"source shape and reverse conversions; 11 explicit refusals");

const typedFunctions=[
 ["lua",'local function el(id) return document:getElementById(id) end\nel("rune"):setAttribute("data-ready","yes")',/function\(id\)/],
 ["javascript",'function el(id){return document.getElementById(id)} el("rune").setAttribute("data-ready","yes");',/function\(id\)/],
 ["lua",'local ctx=document:getElementById("art"):getContext("2d")\nlocal function mountain(color,x,y,peak,right) ctx.fillStyle=color;ctx:moveTo(x,y);ctx:lineTo(peak,right);ctx:fill() end\nmountain("#000",1,2,3,4)',/function\(color, x, y, peak, right\)/],
 ["lua",'local palettes={{"a",2},{"b",3},{"c",4}}\nlocal scene=1\nlocal art=document:getElementById("art")\nlocal ctx=art:getContext("2d")\nlocal function draw() local p=palettes[scene];ctx:clearRect(0,0,art.width,art.height);ctx:arc(10,10,p[2],0,math.pi*2);ctx:fillText(p[1],1,2) end\nlocal function advance()scene=scene%#palettes+1;draw() end\nart:addEventListener("click",function()advance()end)\ndraw()',/Math\.PI \* 2/]
];
for(const [language,source,pattern] of typedFunctions){
 const r=translateReadable(source,language,aurora);assert.equal(r.ok,true,JSON.stringify(r));assert.match(r.code,pattern);assert.doesNotMatch(r.code,/\b[HJ]\./);
 const back=translateReadable(r.code,language==="lua"?"javascript":"lua",aurora);assert.equal(back.ok,true,JSON.stringify(back));
}
for(const [language,source] of [
 ["lua",'local function el(id) return document:getElementById(id) end\nel(1)'],
 ["javascript",'function el(id){return document.getElementById(id)} el(1);'],
 ["lua",'local a={1,2,3};local scene=1;local function advance()scene=scene%#a+1 end;scene="bad";advance()'],
 ["lua",'local a={1,2,3};local scene=1;local function advance()scene=scene%#a+1 end;a={1};advance()'],
 ["javascript",'const a=[1,2,3];let scene=1;const advance=()=>{scene=scene%a.length+1;};scene++;advance();'],
 ["lua",'local n=0;local function advance()n="not integer" end;advance()']
]){
 const r=translateReadable(source,language,aurora);assert.equal(r.ok,false,JSON.stringify(r));assert.equal(r.code,null);
}
console.log("READABLE_FIXED_SIGNATURE_AND_CYCLIC_CAPTURE_OK",typedFunctions.length,"round trips; six invalid signature/invariant cases refused");

const wideCases=[
 'local n=9223372036854775807;n=-n;print(tostring(n));n=-n;print(tostring(n))',
 'local a={1,2,3};local scene=1;local function advance()scene=scene%#a+1 end;scene=99;advance();print(tostring(scene))',
 'local n=9223372036854775807\nn=n+1\nprint(tostring(n))\nprint(n%3)\nn=n-1\nprint(tostring(n))',
 'local n=9007199254740991\nlocal function shift(delta)n=n+delta end\nshift(1);shift(1);print(tostring(n));shift(-1);print(tostring(n))',
 'local n=0\nlocal function advance()n=n+1 end\nadvance();advance();print("Valor:",n)',
 'local values={"a","b","c"};local n=9223372036854775807;local function advance()n=n+1 end;advance();print(values[(n-1)%#values+1]);print("Count: "..n)'
];
for(const source of wideCases){
 const r=translateReadable(source,"lua",aurora);assert.equal(r.ok,true,JSON.stringify(r));
 assert.match(r.code,/BigInt(?:\.asIntN\(64|\()/);assert.equal(execute("javascript",r.code),execute("lua",source));
 const reverse=translateReadable(r.code,"javascript",aurora);assert.equal(reverse.ok,true,JSON.stringify(reverse));
 assert.equal(execute("lua",reverse.code),execute("lua",source));
}
for(const source of ['let n=0n;n=n+1n','console.log(1n)','const n=9223372036854775808n','let n=1n;n=1','const n=Number(1n)']){
 const r=translateReadable(source,"javascript",aurora);assert.equal(r.ok,false,JSON.stringify(r));
}
const cancelledIndex=translateReadable('local function idx() print("once") return 1 end; local a={1,2,3};print(a[(idx()%2)+1])',"lua",aurora);assert.equal(cancelledIndex.ok,true);assert.match(cancelledIndex.code,/a\[\(+idx\(\) % 2\)+\]/);assert.equal(execute("javascript",cancelledIndex.code),"once\n2\n");
console.log("READABLE_SIGNED_64_BIT_WRAP_DIFFERENTIAL_OK",wideCases.length,"real Node/Lua round trips; five unsafe BigInt conversions refused");

// The original emitted reverse Lua wrapped array length in nested grouping.
// Keep evaluating exactly once, prove the captured cyclic range structurally,
// and make direct round trips stable instead of exponentially adding parens.
const repeatedSource=`local palettes={"A","B","C"}
local scene=1
local function advance() scene=((((scene % #((palettes)))) + 1)) end
print(palettes[scene]);advance();print(palettes[scene]);advance();print(palettes[scene]);advance();print(palettes[scene])
`;
const repeatOpts={profile:"aurora",localizedHelpers:false};
let repeatSource=repeatedSource,repeatLanguage="lua";const originalOutput=execute("lua",repeatedSource),stable=new Map();
for(let i=0;i<12;i++){
 const r=translateReadable(repeatSource,repeatLanguage,repeatOpts);assert.equal(r.ok,true,JSON.stringify(r));
 repeatLanguage=repeatLanguage==="lua"?"javascript":"lua";
 assert.equal(execute(repeatLanguage,r.code),originalOutput);
 if(stable.has(repeatLanguage))assert.equal(r.code,stable.get(repeatLanguage),"generated source must not grow across repeated rounds");
 else stable.set(repeatLanguage,r.code);
 repeatSource=r.code;
}
for(const source of [
 'local n=3;print(((n+2)*4));print(-(n-1))',
 'local function idx() print("once");return 1 end;local a={4,9};print(a[((idx()))])',
 'local function arr() print("arr");return {2,4} end;print(#((arr())))'
]){
 const t=translateReadable(source,"lua",repeatOpts);assert.equal(t.ok,true,JSON.stringify(t));assert.equal(execute("javascript",t.code),execute("lua",source));
}
console.log("READABLE_REPEATED_GROUPING_NATIVE_DIFFERENTIAL_OK",12);

