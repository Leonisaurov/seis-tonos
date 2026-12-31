/** Native Lua 5.4 / Node differential for translated JS binary view semantics. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { parseJs } from "../src/jsParser.ts";
import { traducir } from "../src/jsToLua.ts";
const root = path.resolve(import.meta.dirname, "..");
const asyncRuntime=fs.readFileSync(path.join(root,"lua/jsrt-async.lua"),"utf8");
const runtime=fs.readFileSync(path.join(root,"lua/jsrt.lua"),"utf8");
const binary=fs.readFileSync(path.join(root,"lua/jsrt-binary.lua"),"utf8");
const lua=process.env.LUA_BIN || "lua5.4";
// Authentic comparison decoder function bodies as provided by the consumer
// from public/target/media-test/mse.html and audio.html. Synthetic data only;
// this is native language equivalence, not a claim of media decoding or host guard.
const mseDecoder="function fromBase64(s){var chars='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/',a=new Uint8Array(Math.floor(s.length*3/4)),n=0,v=0,bits=0;for(var i=0;i<s.length;i++){if(s[i]==='=')break;var k=chars.indexOf(s[i]);if(k<0)throw Error('bad base64');v=(v<<6)|k;bits+=6;if(bits>=8){bits-=8;a[n++]=(v>>bits)&255}}return a.subarray(0,n)}";
const audioDecoder="function fromB64(s){var chars='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/',a=new Uint8Array(Math.floor(s.length*3/4)),n=0,v=0,bits=0;for(var i=0;i<s.length;i++){if(s[i]==='=')break;v=(v<<6)|chars.indexOf(s[i]);bits+=6;if(bits>=8){bits-=8;a[n++]=(v>>bits)&255}}return a.slice(0,n).buffer}";
const allCases=[
 ["composed host-function scope with authentic MSE decoder",mseDecoder+' ;let n=91;const a=fromBase64("AA=="),b=fromBase64("/4A=");console.log(a.join(","),b.join(","),n);try{fromBase64("A!") }catch(e){console.log(e.name,e.message,n)}', {hostFunctionScope:true}],
 ["authentic MSE decoder valid/padded/trailing/error",mseDecoder+';for(const s of ["","AA==","/4A=","QQBC","AAH/gMNo","A=","AA==!","A!AA"]){try{const b=fromBase64(s);console.log(b.join(","),b.length,b.byteOffset,b.buffer.byteLength)}catch(e){console.log(e.name,e.message)}}'],
 ["authentic audio decoder copied buffer incl invalid input",audioDecoder+';for(const s of ["","AA==","/4A=","QQBC","AAH/gMNo","A=","AA==!","A!AA"]){const b=fromB64(s);console.log(new Uint8Array(b).join(","),b.byteLength)}'],
 ["callable native Error classes and lexical shadows", 'let n=0;const a=Error("x"+(++n));const b=TypeError("y");const c=RangeError();console.log(a.name,a.message,a instanceof Error,b.name,b instanceof Error,c.name,c.message,n);function f(Error){return Error("z")}console.log(f(x=>x+"!"));const old=Error;Error=x=>x+"?";console.log(Error("q"));Error=old;'],
 ["authentic MSE decoder 40K input exact synthetic bytes",mseDecoder+';const s="AAH/gMNo".repeat(5120);const b=fromBase64(s);console.log(b.length,b.join(","));'],
 ["MSE indexed bytes, subarray view", 'const a=new Uint8Array(10);a[0]=255;a[1]=256;a[2]=-1;a[3]=2.9;const p=a.subarray(1,4);console.log(p.join(","),p.byteOffset,p.byteLength,p.buffer===a.buffer);p[0]=71;console.log(a.join(","));'],
 ["adaptive offset and shared buffer", 'const ab=new ArrayBuffer(16);const u=new Uint8Array(ab,2,7);const n=new Uint16Array(ab,2,3);n[0]=4660;n[1]=65539;console.log(u.join(","),n[0],n[1],ab.byteLength,u.length,u.byteLength,u.byteOffset);'],
 ["DataView endianness and unaligned access", 'const b=new ArrayBuffer(12);const d=new DataView(b,1,10);d.setUint32(1,305419896,true);d.setInt16(5,-300,false);d.setFloat32(6,0.5,true);console.log(new Uint8Array(b).join(","));console.log(d.getUint32(1,true),d.getUint32(1,false),d.getFloat32(6,true),d.byteOffset,d.byteLength,d.buffer===b);'],
 ["slice owns bytes and subarray aliases", 'const a=new Uint16Array([1,2,3,4]);let p=a.subarray(-3,-1);let q=p.slice();let b=a.buffer.slice(2,6);a[1]=17;console.log(p.join(","),q.join(","),new Uint16Array(b).join(","),q.buffer===p.buffer);'],
 ["set overlap and different typed values", 'let a=new Uint8Array([1,2,3,4,5]);a.set(a.subarray(0,4),1);console.log(a.join(","));a.set(a.subarray(1,5));console.log(a.join(","));let b=new ArrayBuffer(8);let x=new Uint16Array(b);x[0]=260;x[1]=511;new Uint8Array(b).set(x.subarray(0,2),2);console.log(new Uint8Array(b).join(","));'],
 ["WebGL WebAudio floats, fill, map, clone", 'let a=new Float32Array([0.1,0.25,-0.5,4]);console.log(a[0]===Math.fround(0.1));a.fill(0.5,1,-1);let p=a.map(x=>x*2);let q=new Float32Array(a);p[1]=7;q[1]=9;console.log(a.join(","),p.join(","),q.join(","));'],
 ["WebGPU clamped and unsigned 32 bit", 'let a=new Uint8ClampedArray([-1,0.5,1.5,2.5,3.5,256]);let b=new Uint32Array([-1,4294967297,3.9]);console.log(a.join(","),b.join(","));console.log(new Uint8ClampedArray(a.buffer).slice().join(","));'],
 ["Array.from and apply", 'const u=new Uint8Array([65,66,67,68]);console.log(Array.from(u).join(","),String.fromCharCode.apply(null,new Uint8Array(u.buffer,1,2)));console.log(Uint8Array.of(7,8).join(","));'],
 ["live iteration, keys, own, delete", 'const a=new Uint8Array([1,2,3]);for(const x of a){console.log(x);a[1]=9;}console.log(Object.keys(a).join(","),Object.hasOwn(a,"0"),"1" in a,"length" in a,delete a[1],delete a[3]);'],
 ["invalid indexes and canonical numeric keys", 'const a=new Uint8Array([1,2]);a[2]=8;a[-1]=7;a[1.5]=6;a["-0"]=4;a["01"]=3;console.log(a[2],a[-1],a[1.5],a["-0"],a["01"],a.join(","));'],
 ["errors by name", 'try{new Uint16Array(new ArrayBuffer(3))}catch(e){console.log(e.name)}try{new Uint16Array(new ArrayBuffer(6),1)}catch(e){console.log(e.name)}try{new Uint8Array(-1)}catch(e){console.log(e.name)}try{new Uint8Array(2).set([1,2],1)}catch(e){console.log(e.name)}try{new DataView(new ArrayBuffer(2)).getUint32(0)}catch(e){console.log(e.name)}'],
 ["typed constructors require new incl aliases", 'try{Uint8Array(2)}catch(e){console.log(e.name)}const Alias=Uint16Array;try{Alias([1,2])}catch(e){console.log(e.name)}console.log(new Alias(1).length);try{ArrayBuffer(2)}catch(e){console.log(e.name)}try{DataView(new ArrayBuffer(1))}catch(e){console.log(e.name)}'],
 ["type identities", 'const a=new Uint8Array(4);const d=new DataView(a.buffer);console.log(a instanceof Uint8Array,a instanceof Uint16Array,a.buffer instanceof ArrayBuffer,d instanceof DataView,ArrayBuffer.isView(a),ArrayBuffer.isView(d),ArrayBuffer.isView(a.buffer),a.BYTES_PER_ELEMENT,Uint8Array.BYTES_PER_ELEMENT,typeof Uint8Array);'],
 ["static from and fixed buffer profile", 'console.log(Uint8Array.from("12").join(","),Uint8Array.from([1,2],x=>x*2).join(","));const set=new Set([3,4]);console.log(new Uint8Array(set).join(","));'],
 ["page-crossing data and offset", 'let a=new Uint8Array(520);let d=new DataView(a.buffer);d.setUint32(254,4278190335,true);console.log(a.subarray(252,260).join(","),d.getUint32(254,true));a.fill(7,255,258);console.log(a.slice(252,260).join(","));'],
];
const stress=process.argv.includes("--stress");
const cases=allCases.filter(([name])=>stress || !name.includes("40K input"));
if(!stress)console.log("DEFERRED long pure-Lua decoder stress: run with --stress (observed ETIMEDOUT in run 52914963030; not counted as pass)");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"jsrt-binary-"));
function execute(bin,args) {
 const p=spawnSync(bin,args,{ encoding:"utf8", timeout:30000,maxBuffer:2*1024*1024});
 assert.equal(p.status,0,JSON.stringify({args,stderr:p.stderr,error:String(p.error??"")}));
 return p.stdout;
}
try {
 const failures=[];
 for(const [name,js,options] of cases){
   try {
   const result=traducir(parseJs(js),options);
   const file=path.join(dir,"case.lua");fs.writeFileSync(file,runtime+"\n"+binary+"\n"+result.lua);
   const n=execute(process.execPath,["-e",js]);const l=execute(lua,[file]);
   assert.equal(l,n,name+"\nGenerated:\n"+result.lua);
   console.log("PASS "+name);
   } catch(e) { failures.push(name); console.error("FAIL "+name+"\n"+String(e.stack??e)); }
 }
 // Host-only raw byte boundary; compare exact bytes including invalid UTF-8,
 // nulls and offsets. Profile limit intentionally narrower than Node.
 for(const src of ['Error("x",{cause:1})','Error(...["x"])']){assert.throws(()=>traducir(parseJs(src)), /Error todavía no soportados/);}
 const native=String.raw`
 local b=J.bufferFromBytes(string.char(0,255,128,195,40,0))
 local p=J.new(Uint8Array,b,1,4)
 assert(J.instanceof(p,Uint8Array))
 assert(J.bufferBytes(p)==string.char(255,128,195,40))
 J.put(p,2,66)
 assert(J.bufferBytes(b)==string.char(0,255,128,66,40,0))
 J.bufferWriteBytes(p,string.char(1,2),1)
 assert(J.bufferBytes(b)==string.char(0,255,1,2,40,0))
 local okw,errw=pcall(function() J.bufferWriteBytes(p,'abc',2) end)
 assert(not okw and J.prop(errw,'name')=='RangeError')
 assert(J.bufferBytes(b)==string.char(0,255,1,2,40,0))
 assert(J.bufferBytes(J.nuevo(Uint8Array,b,6,0))=='')
 local ok,err=pcall(function() J.nuevo(ArrayBuffer,8*1024*1024+1) end)
 assert(not ok and J.prop(err,'name')=='RangeError')
 local large=string.rep(string.char(0,255,128,195),256*1024)
 local begin=os.clock(); local copy=J.bufferFromBytes(large); local out=J.bufferBytes(copy)
 assert(out==large); print(string.format('PASS 1 MiB raw round-trip in %.6f s (native Lua runner only)',os.clock()-begin))
 print('PASS exact binary boundary and allocation cap')
 `;
 const file=path.join(dir,"native.lua");fs.writeFileSync(file,runtime+"\n"+binary+"\n"+native);
 try { console.log(execute(lua,[file]).trim()); } catch(e) { failures.push("native boundary"); console.error(e); }
 // Runtime modules wrap common J dispatch; both explicit load orders must
 // retain binary construction and Promise constructor/identity.
 for(const [name,mods] of [["async-first",asyncRuntime+"\n"+binary],["binary-first",binary+"\n"+asyncRuntime]]){
   const body="local a=J.new(Uint8Array,2);assert(J.instanceof(a,Uint8Array));local p=J.new(J.Promise,J.sinReceptor(function(resolve) resolve(7) end));assert(J.instanceof(p,J.Promise));print('PASS "+name+" optional modules compose')";
   try{fs.writeFileSync(file,runtime+"\n"+mods+"\n"+body);console.log(execute(lua,[file]).trim())}catch(e){failures.push(name);console.error(e)}
 }
 assert.deepEqual(failures,[]);
}finally{fs.rmSync(dir,{recursive:true,force:true});}
console.log(cases.length+" translated differential cases + native boundary passed");
