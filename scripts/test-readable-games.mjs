import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {translateGameLua} from "../src/readableGame.ts";
import {reverseGameJavascript} from "../src/readableGameReverse.ts";
import {translateReadable} from "../src/readable.ts";
const lua=process.env.LUA_BIN||"lua5.4";
assert.match(spawnSync(lua,["-v"],{encoding:"utf8"}).stdout+spawnSync(lua,["-v"],{encoding:"utf8"}).stderr,/Lua 5\.4\./);
const exec=(lang,source)=>{
 const r=lang==="lua"?spawnSync(lua,["-"],{input:source,encoding:"utf8",timeout:5000}):spawnSync(process.execPath,["--input-type=module","--eval",source],{encoding:"utf8",timeout:5000});
 assert.equal(r.status,0,r.stderr+"\n"+source.slice(0,1500));return r.stdout;
};
const cases=[
 'local t={};t[1]="one";t[2]="two";t["x"]=42;print(#t,t[1],t.x,t[4]);t[2]=nil;print(#t,t[2],t[nil])',
 'local function x()print("evaluated");return 5 end;print(0 and x(),false and x(),"" or x(),nil or x(),not 0,not nil)',
 'local a={5,6};local i=1;local function idx() print("index");return 1 end;a[idx()],i=20,2;print(a[1],i);a[1],a[1]=1,2;print(a[1]);i,i=3,4;print(i)',
 'local function f()return 1,2,3 end;local a,b,c=f();print(a,b,c);local function g()return f() end;print(g());print((g()),g())',
 'local a,b,c;local function f()return 4,5 end;a,b,c=f();print(a,b,c);local t={f()};print(#t,t[1],t[2]);local function z()return end;print(z())',
 'local ok,v=pcall(function()return 8 end);print(ok,v);local bad,msg=pcall(function()local x=nil;return x.bad end);print(bad,type(msg))',
 'local a=9223372036854775807;a=a+1;print(a,a%3,math.abs(a));print(1.25,string.format("%.1f",1.25),string.format("%.2f",1.125),math.floor(3.9),math.abs(-0.75),-3%2,3%-2)',
 'local sum=0;for i=4,1,-1 do sum=sum+i end;for i=1,4 do if i==3 then break end;sum=sum+i end;print(sum)',
 'local a={1,2,3};for i,v in ipairs(a) do print(i,v);if i==1 then a[2]=9 end end;for n in ("1,22,333"):gmatch("%d+") do print(n) end',
 'local v=3;do local v=4;print(v) end;print(v);local function f(x) x=x+2;return x end;print(f(6))',
 'local s="123,456";print(s:match("^[%d,]+$"));print(("234"):match("^(%d+)$"));print(tonumber("0x1.8p1"),tonumber("12"),tonumber("oops"));print(table.concat({"a",2,3},","))',
 'local t={n=0};local function inc()t.n=t.n+1 end;inc();inc();print(t.n);local a={};local function f()return 7,8 end;a[1],a[2]=f();print(a[1],a[2])'
];
for(const source of cases){
 const x=translateGameLua(source);assert.equal(x.ok,true,JSON.stringify(x));assert.ok(x.code.indexOf("Fin de ayudas semánticas")>x.code.indexOf("programa")||x.code.endsWith("// Fin de ayudas semánticas\n"));
 assert.doesNotMatch(x.code,/\b[HJ]\.(?:tick|at|call)\b|__AuroraConvertedLuaRun|\beval\s*\(/);
 const expected=exec("lua",source);assert.equal(exec("javascript",x.code),expected,x.code.slice(0,1400));
 const y=reverseGameJavascript(x.code);assert.equal(y.ok,true,JSON.stringify(y));assert.equal(exec("lua",y.code),expected,y.code);
}
const original=translateGameLua('local t={};t[1]="before";print(t[1])');
assert.equal(original.ok,true);
const edited=original.code.replace('"before"','"after"');
const editedLua=reverseGameJavascript(edited);assert.equal(editedLua.ok,true);assert.equal(exec("lua",editedLua.code),"after\n");
assert.equal(reverseGameJavascript(original.code.replace("function luaTruthy","function alteredTruthy")).ok,false);
for(const source of ['os.execute("bad")','window.location="bad"','local x=document:getElementById("x");x:setAttribute("onclick","bad")','local x={};x:unknown()','local x=window.fetch']){
 assert.equal(translateGameLua(source).ok,false,source);
}
const direct=translateReadable("local rows,cols,mines=8,8,10","lua",{profile:"aurora",localizedHelpers:true});
assert.equal(direct.ok,true);assert.equal(direct.helpers,undefined);assert.equal(direct.code,"let [rows, cols, mines] = [8, 8, 10];\n");
const assisted=translateReadable("local t={};t[1]=2;print(t[1])","lua",{profile:"aurora",localizedHelpers:true});
assert.ok(assisted.ok&&assisted.helpers?.length>0);
console.log("READABLE_LOCALIZED_SEMANTICS_DIFFERENTIAL_OK",cases.length,"both directions; edited body honored; helper alteration and external capabilities refused");
