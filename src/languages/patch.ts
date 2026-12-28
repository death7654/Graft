import { compareBlocks } from '../analysis/changes';
import { parseCode, type SourceRange } from './dynamic';
import type { LanguageConfigJSON, Stmt } from '../types';
import { exprsOf, walkExpr, walkStmts } from '../types/ast';

// Ignore UI identity and property order while retaining custom fields named "id".
function canonical(value: unknown): string {
  return JSON.stringify(value,(_,v) => {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return v;
    return Object.fromEntries(Object.keys(v).sort().filter(k => !(k === 'id' && typeof v.kind === 'string')).map(k=>[k,v[k]]));
  });
}
const flatten = (ss: Stmt[]) => {
  const out: Stmt[] = [];
  walkStmts(ss,s=>out.push(s));
  return out;
};

// Restrict edits to whole tokens on one header line. Quoted text and comments stay opaque.
type Token = {text:string; start:number};
function tokens(line:string):Token[] {
  const found:Token[]=[];
  for(const m of line.matchAll(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\/|\/\*|#|--|[A-Za-z_]\w*|\d+(?:\.\d+)?/g)) {
    if (['//','/*','#','--'].includes(m[0])) break;
    found.push({text:m[0],start:m.index!});
  }
  return found;
}
function atoms(s:Stmt) {
  const values:(string|number)[]=[];
  if ('name' in s) values.push(s.name);
  if (s.kind==='function') values.push(...s.params);
  for(const expr of exprsOf(s)) walkExpr(expr,e=>{
    if(e.k==='num') values.push(e.v);
    if(e.k==='str') values.push(JSON.stringify(e.v));
    if(e.k==='var') values.push(e.n);
    if(e.k==='call') values.push(e.name);
  });
  return values;
}

export function patchSource(source:string,edited:Stmt[],lang:LanguageConfigJSON) {
  const spans=new Map<string,SourceRange>();
  const old=parseCode(source,lang,spans).prog;
  if (!old) throw Error('Cannot parse the original source.');
  const before=flatten(old),after=flatten(edited);
  const patches:(SourceRange & {original:string;replacement:string})[]=[];
  if(before.length!==after.length) throw Error('A structural edit requires generated code.');
  for(let i=0;i<before.length;i++) {
    const a=before[i],b=after[i];
    if(a.kind!==b.kind) throw Error('Use generated code for changes to block structure.');
    const left=atoms(a),right=atoms(b);
    if(left.length!==right.length) throw Error('Expression structure changed.');
    if(left.every((v,k)=>v===right[k])) continue;
    const range=spans.get(a.id);
    if(!range) throw Error('Cannot locate the edited block in the original.');
    const lineEnd=source.indexOf('\n',range.start);
    const line=source.slice(range.start,lineEnd<0?range.end:Math.min(lineEnd,range.end));
    const parts=tokens(line);
    const byValue=new Map<string,Token[]>();
    for (const token of parts) {
      const key=/^\d/.test(token.text)?String(Number(token.text)):token.text;
      if(!byValue.has(key)) byValue.set(key,[]);
      byValue.get(key)!.push(token);
    }
    const occurrences=new Map<string,number>();
    for(let j=0;j<left.length;j++) {
      const key=String(left[j]),replacement=String(right[j]);
      const index=occurrences.get(key)??0;
      occurrences.set(key,index+1);
      if (left[j]===right[j]) continue;
      const token=byValue.get(key)?.[index];
      if (!token || typeof left[j]!==typeof right[j] ||
        !(typeof right[j]==='number'?Number.isFinite(right[j]):replacement.startsWith('"')||/^[A-Za-z_]\w*$/.test(replacement))) {
        throw Error('Cannot safely replace a token on line '+range.line);
      }
      const start=range.start+token.start;
      patches.push({...range,column:range.column+token.start,start,end:start+token.text.length,original:token.text,replacement});
    }
  }
  const parts:string[]=[];
  let cursor=0;
  for (const p of patches.sort((a,b)=>a.start-b.start)) {
    if (cursor>p.start) throw Error('Overlapping changes.');
    parts.push(source.slice(cursor,p.start),p.replacement);
    cursor=p.end;
  }
  const text=parts.join('')+source.slice(cursor);
  const checked=parseCode(text,lang).prog;
  if (!checked || canonical(checked)!==canonical(edited)) throw Error('Cannot preserve this edit exactly. Export generated code instead.');
  return {text,patches,changes:compareBlocks(old,edited)};
}

export const patchNumbers=patchSource;
