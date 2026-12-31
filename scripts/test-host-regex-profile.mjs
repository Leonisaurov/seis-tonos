import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {parseJs} from '../src/jsParser.ts';
import {traducir} from '../src/jsToLua.ts';
import {resolveHostRegexLiteral,testHostRegex,replaceHostRegex,HOST_REGEX_MAX_CODE_UNITS} from '../src/hostRegexProfile.ts';
const email=/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const group=/\B(?=(\d{3})+(?!\d))/g;
const profile='aurora-nebula-v1',eid='nebula-email-v1',gid='nebula-group-thousands-v1';
assert.equal(resolveHostRegexLiteral(profile,email.source,email.flags),eid);assert.equal(resolveHostRegexLiteral(profile,group.source,group.flags),gid);
for(const bad of [undefined,'other'])assert.equal(resolveHostRegexLiteral(bad,email.source,email.flags),null);
assert.equal(resolveHostRegexLiteral(profile,email.source,'i'),null);assert.equal(resolveHostRegexLiteral(profile,'a','g'),null);assert.equal(resolveHostRegexLiteral(profile,group.source,''),null);
const explicit=['a@b.cc','a@b.😀','a@b.\ud800\udc00','a@b.\ud800','a@b.\ud800x','a@b..c','a@.cc','a@b.c.','a@b.c','@@b.cc','a@b.cc\n','\ufeffa@b.cc','a@b.cc\ufeff','a\u0085@b.cc','a\u200b@b.cc','a@b.cc\u2029','a@b.cc\u2028','123456','abc123','é123','_123','x123456x','1234.5678','😀123456','١٢٣456','123456_','ab12345\n','\ud800123456', '1'.repeat(4096),'a@b.'+'😀'.repeat(2046)];
for(const ws of ['\t','\n','\v','\f','\r',' ','\u00a0','\u1680','\u2000','\u2001','\u2002','\u2003','\u2004','\u2005','\u2006','\u2007','\u2008','\u2009','\u200a','\u2028','\u2029','\u202f','\u205f','\u3000','\ufeff'])for(const x of [ws+'a@b.cc','a'+ws+'@b.cc','a@b'+ws+'.cc','a@b.c'+ws+'c','a@b.cc'+ws])explicit.push(x);
let seed=0x239cae1;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed;};
const alphabet=['0','1','2','3','4','5','6','7','8','9','a','Z','_','@','.','-','é','\u0085','\ufeff','\u200b','\u00a0','\n','\u2028','😀','\ud800','\udc00','中','١'];
for(let i=0;i<7000;i++){let s='';for(let n=random()%97;n>0;n--)s+=alphabet[random()%alphabet.length];explicit.push(s);}
for(const s of explicit){assert.ok(s.length<=HOST_REGEX_MAX_CODE_UNITS);assert.equal(testHostRegex(eid,s),email.test(s),`email ${JSON.stringify(s)}`);assert.equal(replaceHostRegex(gid,s,'.'),s.replace(group,'.'),`group ${JSON.stringify(s)}`);}
for(const invalid of [null,1,'x'.repeat(4097)]){assert.throws(()=>testHostRegex(eid,invalid));assert.throws(()=>replaceHostRegex(gid,invalid,'.'));}assert.throws(()=>testHostRegex(gid,'123'));assert.throws(()=>replaceHostRegex(eid,'a@b.cc','.'));assert.throws(()=>replaceHostRegex(gid,'1234','$&'));
const source=String.raw`const ok=/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test('a@b.cc');const grouped='123456'.replace(/\B(?=(\d{3})+(?!\d))/g,'.');`;
assert.throws(()=>traducir(parseJs(source)),/expresión regular/);const out=traducir(parseJs(source),{hostRegexProfile:profile});assert.equal(out.requiereHostRegex,true);assert.match(out.lua,/J\.regexLiteral\("nebula-email-v1"\)/);assert.match(out.lua,/J\.regexLiteral\("nebula-group-thousands-v1"\)/);assert.match(out.lua,/host regex de perfil explícito/);assert.equal(traducir(parseJs('let x=1')).requiereHostRegex,false);
for(const unsupported of ['const x=/a/g;',String.raw`const x=/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i;`,String.raw`const x=/\B(?=(\d{3})+(?!\d))/;`])assert.throws(()=>traducir(parseJs(unsupported),{hostRegexProfile:profile}),/expresión regular/);
if(process.env.LUA_BIN){execFileSync(process.env.LUA_BIN,['-e','assert(load(io.read("*a")))'],{input:out.lua,encoding:'utf8'});}
console.log('HOST_REGEX_FINITE_V8_DIFFERENTIAL_OK',JSON.stringify({cases:explicit.length,max:HOST_REGEX_MAX_CODE_UNITS,defaultRefusal:true,unicodeWhitespaceAndSurrogates:true,astLiterals:true}));
