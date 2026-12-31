import assert from 'node:assert/strict';import {execFileSync} from 'node:child_process';import {readFileSync} from 'node:fs';import {parseJs} from '../src/jsParser.ts';import {traducir} from '../src/jsToLua.ts';
const lua=process.env.LUA_BIN||'/usr/bin/lua5.4',rt=readFileSync(new URL('../lua/jsrt.lua',import.meta.url),'utf8');
const cases=JSON.parse(readFileSync(new URL('./fixtures/nebula-own-property-cases.json',import.meta.url),'utf8'));
cases.push(`const o={x:0};console.log(o?.hasOwnProperty?.('x'),o?.hasOwnProperty?.('y'));let h=o.hasOwnProperty;console.log(h===o.hasOwnProperty);try{h('x')}catch(e){console.log(e.name)}`);
for(const [index,source] of cases.entries()){const expected=execFileSync(process.execPath,['-e',source],{encoding:'utf8'}),result=traducir(parseJs(source));const actual=execFileSync(lua,['-'],{input:rt+'\n'+result.lua,encoding:'utf8'});assert.equal(actual,expected,'plain own-property case '+index+'\n'+result.lua);}
const direct=rt+String.raw`
local o=J.obj('x',false,'zero',0,'u',nil,'5',1)
assert(J._plainHasOwnProperty(o,'x') and J._plainHasOwnProperty(o,'zero') and J._plainHasOwnProperty(o,'u'))
assert(J._plainHasOwnProperty(o,5) and not J._plainHasOwnProperty(o,'absent'))
assert(not J._plainHasOwnProperty(o,'\1ord') and not J._plainHasOwnProperty(o,'\2secret'))
assert(J.prop(o,'hasOwnProperty')==J.met(o,'hasOwnProperty'))
assert(not pcall(function()J._plainHasOwnProperty(J.arr(1),0)end))
print('OWN_PROPERTY_INTERNAL_KEYS_AND_SCOPE_OK')
`;
assert.match(execFileSync(lua,['-'],{input:direct,encoding:'utf8'}),/OWN_PROPERTY_INTERNAL_KEYS_AND_SCOPE_OK/);console.log('PLAIN_OBJECT_HAS_OWN_PROPERTY_NODE_LUA_OK',JSON.stringify({cases:cases.length,shadowing:true,undefinedPresent:true,typedScope:true}));
