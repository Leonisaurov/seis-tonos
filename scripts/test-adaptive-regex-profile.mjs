import assert from 'node:assert/strict';
import {parseJs} from '../src/jsParser.ts';
import {traducir} from '../src/jsToLua.ts';
import {resolveHostRegexLiteral,matchAdaptiveRegex,matchAllAdaptiveRegex,splitAdaptiveRegex,manifestAttribute,ADAPTIVE_MAX_CODE_UNITS,ADAPTIVE_MAX_MATCHES} from '../src/hostRegexProfile.ts';
const profile='aurora-adaptive-v1';
const rules=[
 [/\r?\n/,'adaptive-lines-v1','split'],
 [/<AdaptationSet([^>]*)>/,'adaptive-adaptation-v1','match'],
 [/<Representation([^>]*)>([\s\S]*?)<\/Representation>/g,'adaptive-representation-v1','matchAll'],
 [/<Initialization([^>]*)\/>/,'adaptive-initialization-v1','match'],
 [/<SegmentURL([^>]*)\/>/g,'adaptive-segment-v1','matchAll'],
 [/CODECS="([^"]+)"/,'adaptive-codecs-v1','match'],
 [/RESOLUTION=(\d+)x/,'adaptive-resolution-v1','match'],
 [/URI="([^"]+)"/,'adaptive-uri-v1','match'],
];
const norm=m=>m===null?null:{index:m.index,captures:Array.from(m)};
let n=0;
function check(s){
 for(const [re,id,op] of rules){
  assert.equal(resolveHostRegexLiteral(profile,re.source,re.flags),id);
  assert.equal(resolveHostRegexLiteral('aurora-nebula-v1',re.source,re.flags),null);
  if(op==='split')assert.deepEqual(splitAdaptiveRegex(id,s),s.split(re),s);
  else if(op==='match')assert.deepEqual(matchAdaptiveRegex(id,s),norm(s.match(re)),s);
  else assert.deepEqual(matchAllAdaptiveRegex(id,s),Array.from(s.matchAll(re),norm),s);
  n++;
 }
 for(const name of ['codecs','id','width','sourceURL','media']){
  assert.deepEqual(manifestAttribute(s,name),norm(s.match(new RegExp('(?:^|\\s)'+name+'="([^"]+)"'))),s);n++;
 }
}
const dash='<MPD><AdaptationSet codecs="avc1.42E01E"><Representation id="low" width="320"><Initialization sourceURL="low-init.mp4"/><SegmentURL media="low-1.m4s"/><SegmentURL media="low-2.m4s"/><SegmentURL media="low-3.m4s"/></Representation><Representation id="high" width="640"><Initialization sourceURL="high-init.mp4"/><SegmentURL media="high-1.m4s"/><SegmentURL media="high-2.m4s"/><SegmentURL media="high-3.m4s"/></Representation></AdaptationSet></MPD>';
const hls='#EXTM3U\r\n#EXT-X-STREAM-INF:BANDWIDTH=100,CODECS="avc1.42E01E",RESOLUTION=320x180\r\nlow.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=200,CODECS="avc1.42E01E",RESOLUTION=640x360\nhigh.m3u8\n#EXT-X-MAP:URI="init.mp4"\nseg1.m4s\n';
// Exact structure from Aurora tests/pack-adaptive-fixtures.mjs, dimensions,
 // durations, names and line endings retained; codec value is illustrative.
const reps=[['low',160,90,64000],['high',320,180,192000]].map(([id,width,height,bandwidth])=>({id,width,height,bandwidth,codec:'avc1.42e01e, mp4a.40.2',segments:[1,2,3].map(i=>id+'-'+i+'.m4s')}));
const packedMpd='<?xml version="1.0" encoding="UTF-8"?>\n<MPD xmlns="urn:mpeg:dash:schema:mpd:2011" type="static" mediaPresentationDuration="PT3.032S" minBufferTime="PT1S" profiles="urn:mpeg:dash:profile:isoff-main:2011">\n<Period start="PT0S"><AdaptationSet mimeType="video/mp4" segmentAlignment="true" codecs="'+reps[0].codec+'">\n'+reps.map(r=>'<Representation id="'+r.id+'" bandwidth="'+r.bandwidth+'" width="'+r.width+'" height="'+r.height+'"><SegmentList timescale="1000"><SegmentTimeline><S d="1000" r="1"/><S d="1032"/></SegmentTimeline><Initialization sourceURL="'+r.id+'-init.mp4"/>'+r.segments.map(s=>'<SegmentURL media="'+s+'"/>').join('')+'</SegmentList></Representation>').join('\n')+'\n</AdaptationSet></Period></MPD>\n';
const packedMaster=['#EXTM3U','#EXT-X-VERSION:7','#EXT-X-INDEPENDENT-SEGMENTS',...reps.flatMap(r=>['#EXT-X-STREAM-INF:BANDWIDTH='+r.bandwidth+',RESOLUTION='+r.width+'x'+r.height+',CODECS="'+r.codec+'"',r.id+'.m3u8'])].join('\n')+'\n';
const packedMedia=reps.map(r=>['#EXTM3U','#EXT-X-VERSION:7','#EXT-X-TARGETDURATION:2','#EXT-X-MEDIA-SEQUENCE:0','#EXT-X-PLAYLIST-TYPE:VOD','#EXT-X-INDEPENDENT-SEGMENTS','#EXT-X-MAP:URI="'+r.id+'-init.mp4"',...r.segments.flatMap((s,i)=>['#EXTINF:'+(i===2?'1.032':'1.000')+',',s]),'#EXT-X-ENDLIST'].join('\n')+'\n');
const cases=[dash,hls,packedMpd,packedMaster,...packedMedia,'','\n','\r','\r\n','\r\r\n','\r\n\n','<Representation><Representation>\n</Representation></Representation>','<SegmentURL/><SegmentURL />','<SegmentURL <SegmentURL/>','<SegmentURL wrong><SegmentURL />','<Representation></Representation>','<Representation foo ><Representation>','CODECS=""CODECS="A"','URI="abc','RESOLUTION=١x RESOLUTION=12x','id="" id="x"','xid="bad" id="good"','\ufeffid="😀\ud800"','x\u0085id="bad"','x\u2028id="good"'];
const pieces=['<Representation','</Representation>','<AdaptationSet','<Initialization','<SegmentURL','/>','>','<','CODECS="','RESOLUTION=','URI="','id="','width="','media="','sourceURL="','codecs="','"','\n','\r','\u00a0','\u2028','\u2029','\ufeff','\u0085','\u200b','\ud800','\udc00','😀','123','x','aa',' '];
let seed=0x51b9dc3;const rnd=()=>seed=(Math.imul(seed,1664525)+1013904223)>>>0;
for(let i=0;i<8000;i++){let s='';for(let j=1+rnd()%50;j>0;j--)s+=pieces[rnd()%pieces.length];cases.push(s);}
for(const s of cases)check(s);
for(const ws of ['\t','\n','\v','\f','\r',' ','\u00a0','\u1680','\u2000','\u2001','\u2002','\u2003','\u2004','\u2005','\u2006','\u2007','\u2008','\u2009','\u200a','\u2028','\u2029','\u202f','\u205f','\u3000','\ufeff'])check('x'+ws+'media="x"');
check('a'.repeat(ADAPTIVE_MAX_CODE_UNITS));
assert.throws(()=>splitAdaptiveRegex('adaptive-lines-v1','\n'.repeat(ADAPTIVE_MAX_MATCHES+1)),/budget/);
assert.throws(()=>matchAllAdaptiveRegex('adaptive-segment-v1','<SegmentURL/>'.repeat(ADAPTIVE_MAX_MATCHES+1)),/budget/);
assert.throws(()=>matchAdaptiveRegex('adaptive-uri-v1','x'.repeat(ADAPTIVE_MAX_CODE_UNITS+1)),/budget/);
assert.throws(()=>manifestAttribute('id="x"','.*'),/Unknown/);
assert.throws(()=>matchAdaptiveRegex('adaptive-segment-v1','<SegmentURL/>'));
assert.throws(()=>matchAllAdaptiveRegex('adaptive-uri-v1','URI="a"'));
assert.throws(()=>splitAdaptiveRegex('adaptive-uri-v1','URI="a"'));
const code=rules.map(([r],i)=>'const r'+i+'='+r.toString()+';').join('\n')+'\nfunction attr(text,name){var m=text.match(new RegExp(\'(?:^|\\\\s)\'+name+\'="([^"]+)"\'));return m?m[1]:\'\'}';
const out=traducir(parseJs(code),{hostRegexProfile:profile,hostFunctionScope:true});assert.equal(out.requiereHostRegex,true);
for(const [,id] of rules)assert.ok(out.lua.includes('J.regexLiteral("'+id+'")'));
assert.match(out.lua,/J\.manifestAttributeRegex\(name\)/);
assert.throws(()=>traducir(parseJs(code)),/expresión regular/);
for(const bad of ['new RegExp(".*");','new RegExp(name);','new RegExp("(?:^|\\\\s)"+name+"=\\"([^\\"]+)\\"","g");','RegExp(".*");','RegExp = x;','const r=/a/g;'])assert.throws(()=>traducir(parseJs(bad),{hostRegexProfile:profile}),/RegExp|expresión regular/);
const shadow=traducir(parseJs('function f(RegExp){return new RegExp("x")};'),{hostRegexProfile:profile});assert.equal(shadow.requiereHostRegex,false);
assert.deepEqual(resolveHostRegexLiteral(profile, 'a','g'),null);
console.log('ADAPTIVE_MANIFEST_FINITE_V8_DIFFERENTIAL_OK',JSON.stringify({cases:cases.length,comparisons:n,bounds:true,actualManifestShape:true,utf16:true,defaultRefusal:true,exactAstConstructor:true}));
