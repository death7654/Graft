import type {SymbolTable} from './projectSymbols';
import type { BuiltinKind, LanguageConfigJSON } from '../types';
import {blockRegistry} from './contracts';
import {library} from './libraries';
import type {resolveModules} from './project';
import { highlightOf,tokenize } from './highlight';
export interface Suggestion { label: string; detail: string; insert: string; cursor: number }
const DEF: Record<string, string> = { name: 'item', value: '0', times: '3', cond: 'x > 0', from: '0', to: '10', iter: 'i', fmt: '%d' };
const WHAT: Record<BuiltinKind, string> = { set: 'set a variable', change: 'change a variable', print: 'show output', push: 'add to a list', repeat: 'repeat loop', for: 'count with a variable', while: 'loop while true', if: 'if condition', break: 'leave the loop', continue: 'next round' };
const BLOCKS: BuiltinKind[] = ['repeat', 'for', 'while', 'if'];
interface Entry { id: string; open: string; close?: string; detail: string; block: boolean; defs: Record<string, string> }

/** Suggestions come from the active language's templates and custom blocks, so hot-swapping a language changes them too. */
function basic(text: string, caret: number, l: LanguageConfigJSON, force = false): { items: Suggestion[]; start: number } {
  const before = text.slice(Math.max(0,caret-8192), caret);
  const prefix = before.match(/[A-Za-z_]\w*$/)?.[0] ?? ''; const start = caret - prefix.length;
  if (!prefix && !force) return { items: [], start };
  const lineStart = before.lastIndexOf('\n') + 1;
  const indent = before.slice(lineStart).match(/^\s*/)![0];
  const atLineStart = before.slice(lineStart, before.length-prefix.length).trim() === '';
  const p = prefix.toLowerCase(); const out: Suggestion[] = []; const seen = new Set<string>();
  const entries: Entry[] = [];
  for (const [kind, t] of Object.entries(l.templates) as [BuiltinKind, { open: string; close?: string }][]) entries.push({ id: kind, open: t.open, close: t.close, detail: WHAT[kind], block: BLOCKS.includes(kind), defs: DEF });
  for (const d of l.customBlocks ?? []) {
    if (d.shape === 'value'||d.dynamic) continue;
    const defs = { ...DEF, ...Object.fromEntries((d.args ?? []).map((a) => [a.name, String(a.default ?? (a.kind === 'name' ? 'x' : a.kind === 'dropdown' ? a.options?.[0] ?? '' : 0))])) };
    entries.push({ id: d.id, open: d.code.open, close: d.code.close, detail: d.message.replace(/\{(\w+)\}/g, '…'), block: d.shape === 'container', defs });
  }
  if (atLineStart) {
    for (const e of entries) {
      const kw = e.open.match(/^[A-Za-z_.:]+/)?.[0] ?? '';
      if (![kw, e.id].some((k) => k.toLowerCase().startsWith(p))) continue;
      const head = e.open.replace(/\{(\w+)\}/g, (_, k: string) => e.defs[k] ?? k);
      const body = e.block ? `\n${indent}${l.indent}` : ''; const tail = e.block && e.close ? `\n${indent}${e.close}` : '';
      out.push({ label: kw || e.id, detail: e.detail, insert: head + body + tail, cursor: (head + body).length }); seen.add(kw || e.id);
    }
  }
  const kws = new Set<string>(highlightOf(l).keywords);
  entries.forEach((e) => e.open.replace(/\{\w+\}/g, ' ').match(/[A-Za-z_]\w*/g)?.forEach((w) => kws.add(w)));
  const rest = `${text.slice(Math.max(0,start-32000), start)} ${text.slice(caret,caret+32000)}`;
  new Set(rest.match(/(?<![.\w])[A-Za-z_]\w*/g) ?? []).forEach((w) => {
    if (!kws.has(w) && w !== prefix && w.toLowerCase().startsWith(p)) { out.push({ label: w, detail: 'variable', insert: w, cursor: w.length }); seen.add(w); }
  });
  kws.forEach((w) => { if (!seen.has(w) && w.toLowerCase().startsWith(p) && w !== prefix) out.push({ label: w, detail: 'keyword', insert: w, cursor: w.length }); });
  return { items: out.slice(0, 16), start };
}

type Indexed=Suggestion & {key:string};
export interface CompletionIndex {functions:Indexed[];packages:Indexed[];symbols?:SymbolTable;members?:Map<string,Indexed[]>}
export function completionIndex(graph:Pick<ReturnType<typeof resolveModules>,"defs">,packages:string[],language:string,symbols?:SymbolTable,blocks?:LanguageConfigJSON["customBlocks"]):CompletionIndex{
  const functions:Indexed[]=[];
  const owners=new Map<string,Set<number>>();
  for(const [key,records] of symbols?.visible??[])owners.set(key,new Set(records.map(d=>d.file)));
  for(const [alias,defs] of symbols?.visible??[]){
    for(const d of defs){
      if(alias===d.scope+d.name)continue;
      const call=d.kind==='function';
      functions.push({key:alias.toLowerCase(),label:alias,detail:d.signature+' - '+d.path,
        insert:alias+(call?'()':''),cursor:alias.length+(call?d.signature.endsWith('()')?2:1:0)});
    }
  }
  let fileIndex=-1;
  for(const [file,defs] of graph.defs){
    fileIndex++;
    for(const {name,params} of defs){
      if(owners.has(name)&&!owners.get(name)!.has(fileIndex))continue;
      functions.push({key:name.toLowerCase(),label:name,detail:'('+params.join(', ')+') - '+file.name,
        insert:name+'()',cursor:name.length+(params.length?1:2)});
    }
  }
  const members=new Map<string,Indexed[]>();
  if(symbols){
    for(const [scope,defs] of symbols.members){
      members.set(scope,defs.map(d=>({
        label:d.name,key:d.name.toLowerCase(),detail:d.signature+' - '+d.path,
        insert:d.kind==='type'?d.name:d.name+'()',cursor:d.name.length+(d.kind==='type'?0:d.signature.endsWith('()')?2:1)
      })));
    }
    for(const defs of symbols.names.values())for(const d of defs){
      if(owners.has(d.scope+d.name)&&!owners.get(d.scope+d.name)!.has(d.file))continue;
      if(!d.scope&&d.kind==='function'&&d.template){
        functions.push({key:d.name.toLowerCase(),label:d.name,insert:d.name+'()',cursor:d.name.length+1,detail:d.signature+' - '+d.path});
      }
      if(!d.scope&&d.kind==='type')functions.push({key:d.name.toLowerCase(),label:d.name,insert:d.name,cursor:d.name.length,detail:'Type - '+d.path});
    }
  }
  // API blocks come from inspected declarations. Never execute a package to
  // discover names or infer that a package exports an arbitrary method.
  const apiModules=new Set<string>();
  for(const block of blocks??[]){
    if(!block.id.startsWith('api_')||!block.nativeOnly)continue;
    const match=/^((?:[A-Za-z_]\w*(?:\.|::))*)([A-Za-z_]\w*)\(/.exec(block.code.open);
    if(!match)continue;
    const [,owner,label]=match;
    const row={key:label.toLowerCase(),label,detail:'Library API - '+block.message,
      insert:label+'()',cursor:label.length+(block.args?.length?1:2)};
    if(!owner)functions.push(row);
    else{
      if(owner.endsWith('.'))apiModules.add(owner.slice(0,-1));
      const rows=members.get(owner)??[];
      rows.push(row);
      members.set(owner,rows);
    }
  }
  const names=new Set(packages.map(pkg=>library(pkg)?.name??pkg));
  for(const name of apiModules)names.add(name);
  const modules=[...names].map(pkg=>{
    const name=language==='rust'?pkg.replace(/-/g,'_'):pkg;
    return {key:name.toLowerCase(),label:name,detail:language==='rust'?'cached crate':'package',insert:name,cursor:name.length};
  });
  const order=(a:Indexed,b:Indexed)=>a.key<b.key?-1:a.key>b.key?1:0;
  if(language==='cpp'||language==='c'){
    for(const path of symbols?.headers??[])modules.push({key:path.toLowerCase(),label:path,detail:'Project header',insert:path,cursor:path.length});
  }
  const group=(rows:Indexed[])=>{
    const result:Indexed[]=[];
    for(const row of rows.sort(order)){
      const last=result[result.length-1];
      if(last&&last.label===row.label){
        if(last.detail.length<180)last.detail+=' / '+row.detail;
        else if(!last.detail.endsWith('...'))last.detail+=' ...';
        if(last.insert.endsWith('()'))last.cursor=last.label.length+1;
      }else result.push({...row});
    }
    return result;
  };
  for(const [scope,rows] of members)members.set(scope,group(rows));
  return {functions:group(functions),packages:modules.sort(order),symbols,members};
}

// Project-wide lookup stays logarithmic even when a language has thousands of packages.
function lookup(index:Indexed[],prefix:string){
  const p=prefix.toLowerCase();
  let low=0,high=index.length;
  while(low<high){
    const mid=(low+high)>>>1;
    if(index[mid].key<p)low=mid+1;else high=mid;
  }
  return index.slice(low,low+12).filter(s=>s.key.startsWith(p));
}

const imports:Record<string,RegExp>={
  python:/^\s*(?:from|import)\s+([\w.]*)$/,
  rust:/^\s*(?:pub\s+)?use\s+(\w*)$/,
  javascript:/(?:\b(?:from|import)\s*|\b(?:require|import)\(\s*)['"]([@\w./-]*)$/,
  ruby:/^\s*require\s*['"]([\w./-]*)$/,
  lua:/\brequire\s*\(?\s*['"]([\w./-]*)$/,
  r:/\b(?:library|require)\(\s*['"]?([\w.]*)$/,
  c:/^\s*#\s*include\s*[<"]([\w. /-]*)$/
};
imports.typescript=imports.javascript;
imports.cpp=imports.c;

export function suggest(text:string,caret:number,lang:LanguageConfigJSON,force=false,index?:CompletionIndex){
  const before=text.slice(Math.max(0,caret-8192),caret);
  const line=before.slice(before.lastIndexOf('\n')+1);
  const module=imports[lang.id]?.exec?.(line);
  const prefix=module?.[1]??line.match(/[a-zA-Z_]\w*$/)?.[0]??'';
  const start=caret-prefix.length;
  const tail=text.slice(caret,caret+512);
  const suffix=tail.match(module?/^[@\w./-]*/:/^\w*/)?.[0]??'';
  // Replacing the stem of an existing punctuated keyword must not duplicate the suffix.
  const mark=tail[suffix.length];
  const punctuation=(mark==='!'||mark==='?')&&highlightOf(lang).keywords.includes(prefix+suffix+mark);
  const end=caret+suffix.length+(punctuation?1:0);
  const items:Suggestion[]=[];
  const seen=new Set<string>();
  const result={items,start,end};
  const add=(s:Suggestion)=>{
    if(items.length===8||seen.has(s.label)||!force&&s.insert===prefix+suffix)return;
    seen.add(s.label);
    items.push(s);
  };
  const tok=tokenize(line,lang).pop();
  if(tok?.cls==='tk-c'||(!module&&tok?.cls==='tk-s'))return result;
  if(module){
    for(const item of lookup(index?.packages??[],prefix))add(item);
    return result;
  }
  const left=line.slice(0,line.length-prefix.length);
  const member=left.match(/([A-Za-z_]\w*)(\.|::|->)$/);
  if(!prefix&&!force&&!member)return result;

  const p=prefix.toLowerCase();
  const followsCall=/^\s*\(/.test(tail.slice(suffix.length));
  const call=(name:string,detail:string)=>{
    if(name.toLowerCase().startsWith(p))add({label:name,detail,insert:name+(followsCall?'':'()'),cursor:name.length+(followsCall?0:1)});
  };
  if(member){
    const receiver=member[1]+member[2];
    const scope=left.match(/(?:[A-Za-z_]\w*::)+$/)?.[0];
    const path=left.match(/(?:[A-Za-z_]\w*\.)+$/)?.[0];
    let owner=scope??path??receiver;
    if(lang.id==='python'&&path===receiver){
      for(const alias of before.matchAll(/(?:^|\n)\s*import\s+([\w.]+)\s+as\s+(\w+)\s*(?=\n|$)/g)){
        if(alias[2]===member[1])owner=alias[1]+'.';
      }
    }
    for(const entry of lookup(index?.members?.get(owner)??[],prefix)){
      add(followsCall?{...entry,insert:entry.label,cursor:entry.label.length}:entry);
    }
    const nearby=text.slice(Math.max(0,start-16000),start)+' '+text.slice(end,end+8000);
    for(const match of nearby.matchAll(/([a-zA-Z_]\w*(?:\.|::|->))([A-Za-z_]\w*)(\s*\()?/g)){
      if(match[1]!==receiver||!match[2].toLowerCase().startsWith(p))continue;
      if(match[3])call(match[2],'method');
      else add({label:match[2],detail:'member',insert:match[2],cursor:match[2].length});
      if(items.length===8)break;
    }
    const methods:Record<string,string[]>={
      'javascript:console.':['log','error','warn','info','table'],
      'typescript:console.':['log','error','warn','info','table'],
      'rust:Vec::':['new','with_capacity','from'],
      'rust:String::':['new','from','with_capacity'],
      'python:math.':['sqrt','ceil','floor','sin','cos','log','exp']
    };
    for(const name of methods[lang.id+':'+receiver]??[])call(name,'standard library');
    return result;
  }
  const declaring=/\b(?:def|fn|function|class|struct|let|const|var|type|trait|enum)\s+$/.test(left);
  if(!declaring){
    // Prioritize the enclosing function's parameters over global names.
    if(lang.id==='python'){
      const rows=before.split('\n');
      let depth=rows.pop()!.match(/^\s*/)![0].length;
      for(let i=rows.length-1;i>=0&&depth>0;i--){
        const row=rows[i];
        if(!row.trim()||row.trimStart().startsWith('#'))continue;
        const indent=row.match(/^\s*/)![0].length;
        if(indent>=depth)continue;
        depth=indent;
        const fn=/^\s*(?:async\s+)?def\s+\w+\s*\(([^()]*)\)/.exec(row);
        if(!fn)continue;
        for(const param of fn[1].split(',')){
          const label=/^\s*\**([A-Za-z_]\w*)/.exec(param)?.[1];
          if(label?.toLowerCase().startsWith(p))add({label,detail:'parameter',insert:label,cursor:label.length});
        }
      }
    }
    for(const item of lookup(index?.functions??[],prefix)){
      add(followsCall?{...item,insert:item.label,cursor:item.label.length}:item);
    }
    for(const match of before.slice(0,before.length-prefix.length).matchAll(/(?:^|\n)\s*(?:export\s+|pub\s+|async\s+)*(?:fn|def|function)\s+([A-Za-z_]\w*)\s*\(([^)\n]*)\)/g)){
      call(match[1],'('+match[2]+')');
    }
  }
  const candidates=basic(text,caret,lang,force).items;
  for(const item of candidates)if(item.detail!=='keyword'&&item.detail!=='variable'&&!followsCall)add(item);
  if(!declaring&&prefix)for(const name of blockRegistry.get(lang.id)?.stdlib??[])call(name,'standard library');
  for(const item of candidates)if(!followsCall||!item.insert.includes('('))add(item);
  return result;
}
