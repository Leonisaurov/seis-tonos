import assert from 'node:assert/strict';import {execFileSync} from 'node:child_process';import {readFileSync} from 'node:fs';
const lua=process.env.LUA_BIN||'/usr/bin/lua5.4',rt=readFileSync(new URL('../lua/jsrt.lua',import.meta.url),'utf8');
const q=s=>'"'+Array.from(Buffer.from(s,'utf8'),b=>'\\'+String(b).padStart(3,'0')).join('')+'"';
const cases=[['data:image/png;base64,abc','data:image/png',0],['data:image/png;base64,abc','image/png',5],['data:image/png;base64,abc','data:image/jpeg',0],['abc','a',-5],['abc','',Infinity],['abc','a',Infinity],['abc','',-Infinity],['abc','a',NaN],['abc','b',1.8],['abc','a',-1.8],['abc','c','2'],['abc','b',true],['abc','a',null],['abc','a',undefined],['','',5],['','x',0],['é中abc','中a',1],['é中abc','abc',2],['e\u0301','\u0301',1],['😀hello','😀',0],['😀hello','hi',0],['abc',23,0]];
const lit=v=>v===undefined?'nil':v===null?'J.NULO':v===Infinity?'math.huge':v===-Infinity?'-math.huge':typeof v==='number'&&Number.isNaN(v)?'(0/0)':typeof v==='string'?q(v):String(v);
const statements=cases.map(([s,t,pos])=>`assert((J.met(${q(s)},"startsWith"))(${q(s)},${lit(t)},${lit(pos)})==${s.startsWith(t,pos)})`).join('\n');
const source=rt+'\n'+statements+String.raw`
-- This is the previous byte segmentation and codepoint-substring semantics,
-- preserved for malformed byte strings and astral positions (not a new UTF16 claim).
local function oldSec(s,i)
  local b=string.byte(s,i); if not b then return 1 end
  if b<0x80 or b>=0xC0 then local need
    if b<0x80 then need=0 elseif b<0xE0 then need=1 elseif b<0xF0 then need=2 else need=3 end
    for k=1,need do local c=string.byte(s,i+k);if not c or c<0x80 or c>=0xC0 then return k end end
    return need+1
  end return 1
end
local function offsets(s)local o={1};local i=1;while i<=#s do i=i+oldSec(s,i);o[#o+1]=i end;return o end
local function reference(s,t,pos)t=J.str(t);local o=offsets(s);local n=#o-1;local f=J._enteroInf(pos);if f<0 then f=0 elseif f>n then f=n end;f=math.floor(f);local last=math.min(n,f+#offsets(t)-1);return string.sub(s,o[f+1],o[last+1]-1)==t end
local function check(s,t,p) assert(J.met(s,'startsWith')(s,t,p)==reference(s,t,p),('byte segmentation mismatch %d/%d pos %s'):format(#s,#t,tostring(p))) end
local samples={'',string.char(0),string.char(0xC2),string.char(0xC2,0xA2),string.char(0x80,0x80),string.char(0xF0,0x9F,0x98,0x80),string.char(0xC2,0x80,0x80),string.char(0xFF,0x80,0x80),string.char(0xE1,0x80),'😀abc','é中'}
for _,s in ipairs(samples) do for _,t in ipairs(samples) do for _,p in ipairs({-math.huge,-4,0,1,2,3,99,math.huge}) do check(s,t,p) end end end
math.randomseed(47529)
for n=1,3000 do local s,t='', '';for i=1,math.random(0,24) do s=s..string.char(math.random(0,255)) end
  if n%2==0 then local a,b=math.random(0,#s+1),math.random(0,#s+1);t=s:sub(math.min(a,b),math.max(a,b)) else for i=1,math.random(0,12) do t=t..string.char(math.random(0,255)) end end
  check(s,t,math.random(-5,30))
end
local huge='data:image/png;base64,'..string.rep('A',1024*1024)
local hooks=0;debug.sethook(function() hooks=hooks+1;if hooks>10 then error('prefix exceeded 10000 Lua instruction budget')end end,'',1000)
assert(J.met(huge,'startsWith')(huge,'data:image/png'))
assert(J.met(huge,'startsWith')(huge,'image/png',5))
assert(not J.met(huge,'startsWith')(huge,'data:image/jpeg'))
assert(J.met(huge,'startsWith')(huge,'',math.huge))
debug.sethook()
print('STARTS_WITH_PREFIX_BOUNDED_OK hooks='..hooks)
`;
const result=execFileSync(lua,['-'],{input:source,encoding:'utf8'});assert.match(result,/STARTS_WITH_PREFIX_BOUNDED_OK hooks=\d+/);console.log(result.trim(),JSON.stringify({nodeCases:cases.length,byteParityCases:3968,receiverBytes:1048598}));
