import assert from 'node:assert/strict';import {execFileSync} from 'node:child_process';import {readFileSync} from 'node:fs';
import {parseJs} from '../src/jsParser.ts';import {traducir} from '../src/jsToLua.ts';
const lua=process.env.LUA_BIN||'/usr/bin/lua5.4',rt=readFileSync(new URL('../lua/jsrt.lua',import.meta.url),'utf8');
const cases=[
 ['exact captions expression unknown receiver',`function cue(t){return t.activeCues?.[0]?.id||''}console.log(cue({activeCues:[{id:'caption-1'}]}),cue({activeCues:[]}),cue({activeCues:null}),cue({activeCues:[null]}));`],
 ['false zero empty and nullish distinct',`const o={a:false,b:0,c:''};console.log(o?.a,o?.b,JSON.stringify(o?.c),o?.missing,null?.a,undefined?.a,false?.x,0?.x);`],
 ['receiver/key once and nullish skip',`let n=0;function r(v){n++;return v}function k(){n+=10;return 'x'}console.log(r({x:0})?.[k()],n,r(null)?.[k()],n);`],
 ['nested chain and parentheses propagation boundary',`let n=null;console.log(n?.a.b.c,(n?.a)?.b);try{console.log((n?.a).b)}catch(e){console.log(e.name)}const o={a:null};try{console.log(o?.a.b)}catch(e){console.log(e.name)}console.log(o?.a?.b);`],
 ['optional method receiver and false values',`const o={x:0,m(){return this.x},f(){return false}};console.log(o?.m(),o.m?.(),o?.f?.());`],
 ['optional call argument ordering and bad call',`let n=0;function side(){n++;return 5}const o={nil:null,zero:0,bad:false};console.log(o.nil?.(side()),n,null?.m(side()),n);try{o.zero?.(side())}catch(e){console.log(e.name,n)}try{o.bad?.(side())}catch(e){console.log(e.name,n)}`],
 ['function optional call retains false and zero',`const f=x=>x;console.log(f?.(false),f?.(0),null?.(1));`],
 ['computed method receiver retained while key changes binding',`let o={id:7,m(){return this.id}};const replacement={id:9,m(){return this.id}};function key(){o=replacement;return 'm'}console.log(o?.[key()]?.(),o.id);`],
 ['parenthesized reference retains this and short circuit ends',`const o={id:4,m(){return this.id}};let n=0;function side(){n++}console.log((o?.m)(),(o?.m)?.(),(null?.m)?.(side()),n);try{(null?.m)(side())}catch(e){console.log(e.name,n)}`],
 ['namespace and constructor function representations',`console.log(Math?.abs?.(-3),String?.(0),Number?.('2'),Boolean?.(0),Array?.isArray?.([]));`],
 ['computed numeric and own overridden array method',`const a=[()=>4];a.map=()=>9;console.log(a?.['0']?.(),a?.[0]?.(),a?.map?.());`],
 ['spread snapshot before later argument mutation',`const a=[1,2];function bump(){a[0]=9;return 3}function f(...args){return args.join(',')}console.log(f?.(...a,bump()),a[0]);`],
 ['nested call results continue or short circuit',`let n=0;const o={f(){n++;return {g(){return 8}}}};console.log(o?.f().g?.(),n,null?.f().g(),n);`],
 ['non-null bad function args run before TypeError',`let n=0;function inc(){n++;return 0}let f=false;try{f?.(inc())}catch(e){console.log(e.name,n)}f=0;try{f?.(inc())}catch(e){console.log(e.name,n)}`],
 ['parenthesized optional callee followed by chain',`const o={id:6,f(){return {a:this.id}}};console.log((o?.f)().a);try{console.log((null?.f)().a)}catch(e){console.log(e.name)}`],
];
for(const [label,source] of cases){const expected=execFileSync(process.execPath,['-e',source],{encoding:'utf8'});let actual,result;try{result=traducir(parseJs(source));actual=execFileSync(lua,['-'],{input:rt+'\n'+result.lua,encoding:'utf8'});}catch(e){console.error(label,result?.lua);throw e;}assert.equal(actual,expected,label+'\n'+result.lua);}
const caption=traducir(parseJs(`function cue(t){ return t.activeCues?.[0]?.id || '' }`));assert.match(caption.lua,/J\.at\(/);assert.match(caption.lua,/J\.prop\(/);assert.match(caption.lua,/== J\.NULO/);assert.doesNotMatch(caption.lua,/local l\d+ = nil;/);
assert.throws(()=>traducir(parseJs('let o={a:1};delete o?.a;')),/delete de cadena opcional/);assert.throws(()=>traducir(parseJs('let o={};o?.a=1;')),/opcional/);
console.log('OPTIONAL_CHAIN_NODE_LUA_DIFFERENTIAL_OK',JSON.stringify({cases:cases.length,captionExpression:true,receiverAndKeyOnce:true,nullishOnly:true,falseZeroPreserved:true,nestedBoundary:true,argumentOrdering:true}));
