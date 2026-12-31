import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {parseJs} from '../src/jsParser.ts';
import {traducir} from '../src/jsToLua.ts';
import {marcarAmbitos} from '../src/jsScopes.ts';
const lua=process.env.LUA_BIN||'/usr/bin/lua5.4',rt=readFileSync(new URL('../lua/jsrt.lua',import.meta.url),'utf8');
const cases=[
 ['callback identity and outer reassignment',`let once='outside';let registered;const target={add:f=>registered=f,remove:f=>console.log(f===registered)};let cb=function once(){target.remove(once);return once;};target.add(cb);const old=cb;cb=()=>false;console.log(old()===old,once,cb()===false);`],
 ['recursion and private name not leaked',`const fact=function recurse(n){return n===0?1:n*recurse(n-1)};console.log(fact(5), typeof recurse);try{console.log(recurse)}catch(e){console.log(e.name)}`],
 ['parameter/local/nested function shadow',`const a=function once(once){return once};const b=function once(){let once=6;return once};const c=function once(){const inner=function once(){return once};return [inner()===inner,once]};const d=function once(){const inner=()=>once;return inner()};const ret=c();console.log(a(4),b(),ret[0],ret[1]===c,d()===d);`],
 ['private immutable sloppy and external assignment',`let local='outer';const f=function local(){const a=(local=9),b=(local&&=11),c=(local||=12),d=(local??=14);return [a,b,c,d,local]};const ret=f();console.log(ret[0],ret[1],ret[2]===f,ret[3]===f,ret[4]===f,local);try{console.log(ghost)}catch(e){console.log(e.name)}; const g=function ghost(){ghost=1;return ghost};console.log(g()===g);try{console.log(ghost)}catch(e){console.log(e.name)};`],
 ['strict writes throw and RHS evaluation happens once',`let side=0;const f=function own(){"use strict";try{own=++side}catch(e){console.log(e.name,e.message)}return own};console.log(f()===f,side);`],
 ['strict inherited and escaped directive not strict',`"use strict";const f=function self(){try{self=1}catch(e){console.log(e.name)}return self};console.log(f()===f);`],
 ['escaped non-directive and strict update',String.raw`const f=function self(){"use\x20strict";self=1;return self};console.log(f()===f);const g=function own(){"use strict";try{own++}catch(e){console.log(e.name)}return own};console.log(g()===g);`],
 ['default parameter sees private environment',`const f=function self(a=self){return a};console.log(f()===f,f(9));`],
 ['named object function with this',`const obj={x:2,m:function own(){return [this.x,own]}};const parts=obj.m();console.log(parts[0],parts[1]===obj.m);`],
 ['declarations still use mutable outer binding',`function fn(){return fn}const old=fn;fn=()=>1;console.log(old()===fn,fn());`],
 ['sloppy update and compound discard',`const f=function own(){let a=own++,b=++own,c=own+=1;console.log(Number.isNaN(a),Number.isNaN(b),typeof c);return own};console.log(f()===f);`],
];
for(const [label,source] of cases){const expected=execFileSync(process.execPath,['-e',source],{encoding:'utf8'});const translated=traducir(parseJs(source)).lua;let actual;try{actual=execFileSync(lua,['-'],{input:rt+'\n'+translated,encoding:'utf8'});}catch(error){console.error(label,translated);throw error;}assert.equal(actual,expected,label+'\n'+translated);}
const scope=marcarAmbitos(parseJs(`window.addEventListener('scroll',function once(){window.removeEventListener('scroll',once)});`).body);assert.ok([...scope.keys()].every(x=>x.name!=='once'),'the named callback is not a global or undeclared name');
assert.throws(()=>traducir(parseJs('const f=function own(){for(own of [1]){} }')),/nombre privado/);
console.log('NAMED_FUNCTION_EXPRESSION_NODE_LUA_DIFFERENTIAL_OK',JSON.stringify({cases:cases.length,callbackIdentity:true,immutableWrites:true,shadowing:true}));
