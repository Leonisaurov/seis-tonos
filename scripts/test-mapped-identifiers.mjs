import assert from 'node:assert/strict';import {execFileSync} from 'node:child_process';import {readFileSync} from 'node:fs';
import {parseJs} from '../src/jsParser.ts';import {traducir} from '../src/jsToLua.ts';
const lua=process.env.LUA_BIN||'/usr/bin/lua5.4',rt=readFileSync(new URL('../lua/jsrt.lua',import.meta.url),'utf8');
const cases=[
 ['Nebula style helper names and generator collision',`let jsid1=9,jsid2=8,_=7;function $(x){return x+1}function $all(x){return $(x)+_}console.log($all(jsid1),jsid2,$.name,$all.name);`],
 ['Lua keyword and generated fallback collision',`let js_end=17;let end=3;let $=8;let jsid1=99;console.log(js_end,end,$,jsid1);`],
 ['local block and parameter shadow',`let $=1;function $all($){return $+1}{let $=4;console.log($,$all(7))}console.log($,$all($));`],
 ['mapped var function-local hoisting and no global leakage',`function f(){console.log(typeof $v);if(true){var $v=3}var $v;console.log($v)}f();console.log(typeof $v);try{console.log($v)}catch(e){console.log(e.name)}`],
 ['object shorthand and keys unchanged',`let $=5, $all=8;const obj={$,$all};console.log(Object.keys(obj).join(','),obj.$,obj['$all']);`],
 ['astral Unicode identifier',`const 𐐀=42;const jsid1=5;console.log(𐐀,jsid1);`],
 ['Unicode identifiers and names',`let café=3,π=4;function 加(x){return x+café}console.log(加(π),加.name);`],
 ['mapped function declarations recurse and hoist',`console.log($(5));function $(n){return n===0?1:n*$(n-1)}`],
 ['mapped named function expression private identity',`let $=9;const cb=function $(){return $};console.log(cb()===cb,$,cb.name);`],
 ['mapped parameters with var redeclaration',`function f($=5){var $;return $}console.log(f(),f(8));`],
 ['same helper names in different scopes',`function x(){function $(n){return n+1}return $(2)}function y(){function $(n){return n+2}return $(2)}console.log(x(),y(),typeof $);`],
];
for(const [label,source] of cases){const expected=execFileSync(process.execPath,['-e',source],{encoding:'utf8'}),result=traducir(parseJs(source));let actual;try{actual=execFileSync(lua,['-'],{input:rt+'\n'+result.lua,encoding:'utf8'});}catch(e){console.error(label,result.lua);throw e;}assert.equal(actual,expected,label+'\n'+result.lua);assert.equal(new Set(result.renombrados.map(x=>x.a)).size,result.renombrados.length);for(const pair of result.renombrados)assert.match(pair.a,/^[A-Za-z_][A-Za-z0-9_]*$/);}
const mapped=traducir(parseJs('let jsid1=1;let $=2;let $all=3;console.log(jsid1,$,$all);'));assert.ok(mapped.renombrados.some(x=>x.de==='$'));assert.ok(mapped.renombrados.some(x=>x.de==='$all'));assert.ok(mapped.renombrados.every(x=>x.a!=='jsid1'));assert.throws(()=>traducir(parseJs('$undeclared=1;')),/global no declarada/);assert.throws(()=>traducir(parseJs('function $(){return x}let x=1;')),/captura una declaración léxica posterior/);assert.throws(()=>traducir(parseJs('let x=1;$(1);function $(n){return n+x}')),/uso anterior/);
console.log('MAPPED_JS_IDENTIFIERS_NODE_LUA_DIFFERENTIAL_OK',JSON.stringify({cases:cases.length,collisionFree:true,lexical:true,unicode:true,noRenamedGlobals:true}));
