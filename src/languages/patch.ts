import {structuralPatch,hasStatementMove,type Change} from './structuralPatch';
import {sourceIR} from './sourceIR';
import { compareBlocks } from '../analysis/changes';
import { parseCode } from './dynamic';
import type { CodeLine, LanguageConfigJSON, Stmt } from '../types';
import {atoms,operatorToken} from './expressionIndex';
import { walkStmts } from '../types/ast';

import {canonical} from '../types/equivalence';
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
export function patchSource(source:string,edited:Stmt[],lang:LanguageConfigJSON) {
  return patchTokens(source,edited,lang,sourceIR(source,lang));
}

function patchTokens(source:string,edited:Stmt[],lang:LanguageConfigJSON,document:ReturnType<typeof sourceIR>,path?:string){
  const old=document.parsed.prog;
  if (!old) throw Error('Cannot parse the original source.');
  if(canonical(old)===canonical(edited))return {text:source,patches:[],changes:compareBlocks(old,edited)};
  if(hasStatementMove(old,edited))throw Error('Use source review for structural changes.');
  const before=flatten(old),after=flatten(edited);
  const patches=tokenChanges(source,lang,document,before,after);
  const parts:string[]=[];
  let cursor=0;
  for (const p of patches.sort((a,b)=>a.start-b.start)) {
    if (cursor>p.start) throw Error('Overlapping changes.');
    parts.push(source.slice(cursor,p.start),p.replacement);
    cursor=p.end;
  }
  const text=parts.join('')+source.slice(cursor);
  const checked=parseCode(text,lang,undefined,undefined,{path}).prog;
  if (!checked || canonical(checked)!==canonical(edited)) throw Error('Cannot preserve this edit exactly. Export generated code instead.');
  return {text,patches,changes:compareBlocks(old,edited)};
}

// Plan header edits independently of child bodies. Both the token and
// structural paths reparse the complete file before publishing a plan.
function tokenChanges(source:string,lang:LanguageConfigJSON,document:ReturnType<typeof sourceIR>,
  before:Stmt[],after:Stmt[]){
  const spans=document.ranges;
  const patches:Change[]=[];
  if(before.length!==after.length) throw Error('A structural edit requires generated code.');
  for(let i=0;i<before.length;i++) {
    const a=before[i],b=after[i];
    if(a.kind!==b.kind) throw Error('Use generated code for changes to block structure.');
    const originalAtoms=atoms(a,lang.indexBase);
    const editedAtoms=atoms(b,lang.indexBase);
    const left=originalAtoms.map(v=>v.value),right=editedAtoms.map(v=>v.value);
    if(originalAtoms.some((atom,j)=>atom.operator!==editedAtoms[j]?.operator))throw Error('Expression structure changed.');
    if(left.length!==right.length) throw Error('Expression structure changed.');
    if(left.every((v,k)=>v===right[k])) continue;
    const range=spans.get(a.id);
    const occurrence=document.byStatement.get(a.id);
    if(occurrence&&document.unsupported.has(occurrence.id))
      throw Error('Cannot safely edit native syntax.');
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
      const operator=originalAtoms[j].operator;
      const key=String(left[j]);
      let replacement=String(right[j]);
      const index=occurrences.get(key)??0;
      const operand=originalAtoms[j].expr;
      if(operand&&document.expressions.implicit.has(operand)){
        if(left[j]===right[j])continue;
        if(a.kind!=='for'||operand!==a.from)throw Error('This synthesized operand has no source token.');
        // Materialize a missing Python range start before the existing
        // argument. Never overwrite a literal in the stop expression.
        const prefix=/^([ \t]*for[ \t]+\w+[ \t]+in[ \t]+range[ \t]*\([ \t]*)/.exec(line);
        if(lang.id!=='python'||!document.cst.length||!prefix||a.iterable||
           b.kind!=='for'||b.iterable||b.from.k!=='num'||!Number.isSafeInteger(b.from.v))
          throw Error('Cannot materialize this implicit loop start.');
        const start=range.start+prefix[0].length;
        patches.push({...range,start,end:start,column:range.column+prefix[0].length,
          original:'',replacement:String(b.from.v)+', '});
        continue;
      }
      if(!operator)occurrences.set(key,index+1);
      if (left[j]===right[j]) continue;
      const expr=originalAtoms[j].expr;
      const exact=expr&&document.expressions.byExpression.get(expr)?.token;
      // Once a grammar has supplied ranges, the lexical fallback must not
      // guess which repeated operand or synthesized literal the user edited.
      if(expr&&document.cst.length&&!exact)
        throw Error('No unique expression token on line '+range.line);
      if(operator){
        const spelling=operatorToken(replacement,lang.ops);
        if(!exact||!spelling||lang.opTemplates?.[replacement])throw Error('Cannot safely replace this operator.');
        replacement=spelling;
      }
      const token=exact?{start:exact.start-range.start,text:source.slice(exact.start,exact.end)}:byValue.get(key)?.[index];
      if (!token || typeof left[j]!==typeof right[j] ||
        !operator&&!(typeof right[j]==='number'?Number.isFinite(right[j]):replacement.startsWith('"')||/^[A-Za-z_]\w*$/.test(replacement))) {
        throw Error('Cannot safely replace a token on line '+range.line);
      }
      if(exact&&expr?.k==='num'&&/^(?:True|False|true|false)$/.test(token.text)){
        if(right[j]!==0&&right[j]!==1)throw Error('A boolean literal requires a boolean value.');
        const uppercase=token.text==='True'||token.text==='False';
        replacement=right[j]===1?(uppercase?'True':'true'):(uppercase?'False':'false');
      }
      if(exact&&expr?.k==='str'&&token.text.startsWith("'")&&
         (lang.id==='python'||lang.id==='javascript'||lang.id==='typescript')){
        const next=editedAtoms[j].expr;
        if(next?.k!=='str')throw Error('Cannot change the literal type.');
        replacement="'"+JSON.stringify(next.v).slice(1,-1).replace(/\\"/g,'"').replace(/'/g,"\\'")+"'";
      }
      const start=range.start+token.start;
      const prefix=source.slice(range.start,start);
      const lines=prefix.split('\n');
      patches.push({...range,line:range.line+lines.length-1,column:lines.length===1?range.column+token.start:lines[lines.length-1].length+1,start,end:start+token.text.length,original:token.text,replacement});
    }
  }
  return patches;
}

export const patchNumbers=patchSource;

export type SourceReview=ReturnType<typeof patchSource>&{
  encoding?:import('../services/sourceBytes').Encoding; path:string; generated?:{reason:string;original:string;filename:string};
};

// Source review returns a copy. Only the original language may reuse source ranges.
export function reviewSource(original:{path:string;text:string;encoding?:import('../services/sourceBytes').Encoding},edited:Stmt[],sourceLang:LanguageConfigJSON,
  target:LanguageConfigJSON,lines:readonly CodeLine[]):SourceReview {
  const translated=sourceLang.id!==target.id;
  const {path,text,encoding}=original;
  const document=translated?undefined:sourceIR(text,sourceLang,{path});
  const before=document?document.parsed.prog:parseCode(text,sourceLang,undefined,undefined,{path}).prog;
  if(document){
    try{return {...patchTokens(text,edited,sourceLang,document,path),path,encoding};}
    catch{
      const plan=structuralPatch(text,document,edited,sourceLang,lines,path,
        (a,b)=>tokenChanges(text,sourceLang,document,[a],[b]));
      if(plan&&before)return {...plan,path,encoding,changes:compareBlocks(before,edited)};
    }
  }
  const stem=original.path.split(/[\\/]/).pop()!.replace(/\.[^.]+$/,'');
  return {path:original.path,text:lines.map(row=>row.text).join('\n'),patches:[],
    changes:before?compareBlocks(before,edited):[],
    generated:{original:original.text,filename:'generated-'+stem+'.'+target.fileExtension,
      reason:translated?'The original uses '+sourceLang.name+' and the editor uses '+target.name+'.':
        'These edits cannot be safely mapped to tokens or isolated statements in the original file.'}};
}
