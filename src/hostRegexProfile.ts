/** Explicit finite host data profile. No dynamic RegExp construction, source
 * execution, or regex engine is exposed; the algorithms are linear in text.
 * These two exact ECMAScript non-Unicode literals are the only accepted forms.
 */
export type HostRegexProfile='aurora-nebula-v1'|'aurora-adaptive-v1';
export type HostRegexId='nebula-email-v1'|'nebula-group-thousands-v1'|AdaptiveRegexId;
export const HOST_REGEX_MAX_CODE_UNITS=4096;
export const HOST_REGEX_MAX_UTF8_BYTES=16384;
const EMAIL=String.raw`^[^\s@]+@[^\s@]+\.[^\s@]{2,}$`;
const GROUP=String.raw`\B(?=(\d{3})+(?!\d))`;
export function resolveHostRegexLiteral(profile:unknown,source:unknown,flags:unknown):HostRegexId|null{
  if(profile==='aurora-adaptive-v1')return resolveAdaptiveRegexLiteral(source,flags);
  if(profile!=='aurora-nebula-v1'||typeof source!=='string'||typeof flags!=='string')return null;
  return source===EMAIL&&flags===''?'nebula-email-v1':source===GROUP&&flags==='g'?'nebula-group-thousands-v1':null;
}
function text(input:unknown):string {if(typeof input!=='string'||input.length>HOST_REGEX_MAX_CODE_UNITS)throw new RangeError('Host regex profile requires a string of at most 4096 UTF-16 code units');return input;}
export function testHostRegex(id:unknown,input:unknown):boolean{
  if(id!=='nebula-email-v1')throw new TypeError('Unknown host regex test profile');
  const s=text(input);let at=-1,validDot=false;
  // Exact code-unit semantics: [^\s@]+ permits arbitrary non-whitespace
  // non-@ units, including dots/surrogates; {2,} counts UTF-16 units.
  for(let i=0;i<s.length;i++){
    const c=s[i];if(/\s/.test(c))return false;
    if(c==='@'){if(at!==-1||i===0)return false;at=i;}
    else if(c==='.'&&at!==-1&&i>at+1&&i<s.length-2)validDot=true;
  }
  return at!==-1&&validDot;
}
const digit=(c:string|undefined)=>c!==undefined&&c>='0'&&c<='9';
const word=(c:string|undefined)=>c!==undefined&&(digit(c)||c>='A'&&c<='Z'||c>='a'&&c<='z'||c==='_');
export function replaceHostRegex(id:unknown,input:unknown,replacement:unknown):string{
  if(id!=='nebula-group-thousands-v1'||replacement!=='.')throw new TypeError('Unknown host regex replacement profile');
  const s=text(input);const pieces:string[]=[];
  // The lookahead is true at positions with a positive remaining multiple of
  // three ASCII digits followed by non-digit/end. \B before a digit requires
  // an ASCII word unit on the left. Detect whole runs once, avoiding repeated
  // lookahead/backtracking even for maximum-length adversarial input.
  for(let i=0;i<s.length;){if(!digit(s[i])){pieces.push(s[i++]);continue;}let end=i+1;while(end<s.length&&digit(s[end]))end++;
    while(i<end){if((end-i)%3===0&&word(s[i-1]))pieces.push('.');pieces.push(s[i++]);}
  }
  return pieces.join('');
}

/** Exact finite manifest profile. UTF-16 offsets and captures match non-u
 * ECMAScript regexps; no guest supplied pattern is ever executed. */
const adaptive = [
  [String.raw`\r?\n`,'','adaptive-lines-v1'],
  ['<AdaptationSet([^>]*)>','','adaptive-adaptation-v1'],
  [String.raw`<Representation([^>]*)>([\s\S]*?)<\/Representation>`,'g','adaptive-representation-v1'],
  [String.raw`<Initialization([^>]*)\/>`,'','adaptive-initialization-v1'],
  [String.raw`<SegmentURL([^>]*)\/>`,'g','adaptive-segment-v1'],
  ['CODECS="([^"]+)"','','adaptive-codecs-v1'],
  [String.raw`RESOLUTION=(\d+)x`,'','adaptive-resolution-v1'],
  ['URI="([^"]+)"','','adaptive-uri-v1']
] as const;
export type AdaptiveRegexId=typeof adaptive[number][2];
export const ADAPTIVE_MAX_CODE_UNITS=65536;
export const ADAPTIVE_MAX_MATCHES=4096;
export const ADAPTIVE_MAX_OUTPUT_CODE_UNITS=262144;
function resolveAdaptiveRegexLiteral(source:unknown,flags:unknown):AdaptiveRegexId|null {
  return adaptive.find(x=>x[0]===source&&x[1]===flags)?.[2]??null;
}
function manifestText(input:unknown):string {
  if(typeof input!=='string'||input.length>ADAPTIVE_MAX_CODE_UNITS)throw new RangeError('Adaptive manifest text exceeds UTF-16 budget');
  return input;
}
export interface AdaptiveMatch {index:number;captures:string[]}
function matchAt(s:string,id:AdaptiveRegexId,from:number):AdaptiveMatch|null {
  if(id==='adaptive-lines-v1'){
    const nl=s.indexOf('\n',from);if(nl<0)return null;const index=nl>from&&s[nl-1]==='\r'?nl-1:nl;return {index,captures:[s.slice(index,nl+1)]};
  }
  if(id==='adaptive-codecs-v1'||id==='adaptive-uri-v1'||id==='adaptive-resolution-v1'){
    const prefix=id==='adaptive-codecs-v1'?'CODECS="':id==='adaptive-uri-v1'?'URI="':'RESOLUTION=';
    for(let pos=from;;){const index=s.indexOf(prefix,pos);if(index<0)return null;const start=index+prefix.length;let end=start;
      if(id==='adaptive-resolution-v1'){while(digit(s[end]))end++;if(end>start&&s[end]==='x')return {index,captures:[s.slice(index,end+1),s.slice(start,end)]};}
      else {end=s.indexOf('"',start);if(end<0)return null;if(end>start)return {index,captures:[s.slice(index,end+1),s.slice(start,end)]};}
      pos=Math.max(start,end);
    }
  }
  const prefix=id==='adaptive-adaptation-v1'?'<AdaptationSet':id==='adaptive-representation-v1'?'<Representation':id==='adaptive-initialization-v1'?'<Initialization':'<SegmentURL';
  const selfClosing=id==='adaptive-initialization-v1'||id==='adaptive-segment-v1';
  for(let pos=from;;){const index=s.indexOf(prefix,pos);if(index<0)return null;const start=index+prefix.length;const end=s.indexOf('>',start);if(end<0)return null;
    if(selfClosing&&s[end-1]!=='/'){pos=end+1;continue;}
    if(id==='adaptive-representation-v1'){
      const close=s.indexOf('</Representation>',end+1);if(close<0)return null;return {index,captures:[s.slice(index,close+17),s.slice(start,end),s.slice(end+1,close)]};
    }
    return {index,captures:[s.slice(index,end+1),s.slice(start,selfClosing?end-1:end)]};
  }
}
function checkId(id:unknown):AdaptiveRegexId {
  if(!adaptive.some(x=>x[2]===id))throw new TypeError('Unknown adaptive regex token');return id as AdaptiveRegexId;
}
function collect(s:string,token:AdaptiveRegexId):AdaptiveMatch[]{
  const out:AdaptiveMatch[]=[];let pos=0,total=0;
  while(pos<s.length){const m=matchAt(s,token,pos);if(!m)break;total+=m.captures.reduce((n,c)=>n+c.length,0);
    if(out.length>=ADAPTIVE_MAX_MATCHES||total>ADAPTIVE_MAX_OUTPUT_CODE_UNITS)throw new RangeError('Adaptive match output exceeds budget');
    out.push(m);pos=m.index+m.captures[0].length;
  }return out;
}
export function matchAdaptiveRegex(id:unknown,input:unknown):AdaptiveMatch|null{
  const token=checkId(id);if(token==='adaptive-representation-v1'||token==='adaptive-segment-v1'||token==='adaptive-lines-v1')throw new TypeError('Token requires matchAll or split');
  return matchAt(manifestText(input),token,0);
}
export function matchAllAdaptiveRegex(id:unknown,input:unknown):AdaptiveMatch[]{
  const token=checkId(id);if(token!=='adaptive-representation-v1'&&token!=='adaptive-segment-v1')throw new TypeError('Token is not a global manifest match');
  return collect(manifestText(input),token);
}
export function splitAdaptiveRegex(id:unknown,input:unknown):string[]{
  if(id!=='adaptive-lines-v1')throw new TypeError('Token is not a line split');
  const s=manifestText(input);let pos=0;const out:string[]=[];
  for(const m of collect(s,id)){out.push(s.slice(pos,m.index));pos=m.index+m.captures[0].length;}out.push(s.slice(pos));return out;
}
const attrNames=new Set(['codecs','id','width','sourceURL','media']);
export function manifestAttribute(input:unknown,name:unknown):AdaptiveMatch|null {
  const s=manifestText(input);if(typeof name!=='string'||!attrNames.has(name))throw new TypeError('Unknown manifest attribute name');
  const prefix=name+'="';
  for(let pos=0;;){const at=s.indexOf(prefix,pos);if(at<0)return null;const start=at+prefix.length;
    if(at===0||/\s/.test(s[at-1])){const end=s.indexOf('"',start);if(end<0)return null;if(end>start){const index=at===0?0:at-1;return {index,captures:[s.slice(index,end+1),s.slice(start,end)]};}pos=end+1;}
    else pos=start;
  }
}
