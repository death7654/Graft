import type {LanguageConfigJSON,Expr,Stmt} from '../types';
import {walkStmts,exprsOf,walkExpr} from '../types/ast';
import {runProgram} from '../engine/interpreter';
import {blockRegistry,roleName} from './contracts';
import {simLookup} from './customInfo';
import {parseCode} from './dynamic';
import {generate} from './generator';
import {grammarKind,grammarKinds} from './syntax';
import {languageWords,tokenize} from './highlight';

const extras=import.meta.glob('./modules/*/certification.json',{eager:true,import:'default'}) as Record<string,string[]>;
const num=(v:number):Expr=>({k:'num',v});
const variable:Expr={k:'var',n:'total'};
const initial:Stmt={kind:'set',id:'a',name:'total',value:num(40)};
const show:Stmt={kind:'print',id:'out',value:variable};
const samples:Record<string,Stmt[]>={
  arithmetic:[{kind:'print',id:'p',value:{k:'bin',op:'*',a:num(6),b:num(7)}}],
  branch:[initial,{kind:'if',id:'check',cond:{k:'bin',op:'<',a:variable,b:num(41)},
    body:[{kind:'change',name:'total',id:'b',value:num(2)}]},show],
  loop:[initial,{kind:'repeat',id:'loop',times:num(2),body:[{kind:'change',name:'total',id:'inc',value:num(1)}]},show],
};
const unique=(values:string[])=>Array.from(new Set(values)).sort();
function coverage(declared:string[],observed:Set<string>){
  const missing=declared.filter(item=>!observed.has(item));
  return {declared:declared.length,observed:declared.length-missing.length,missing};
}

// Measured by executing only built-in simulator cases. Structural inputs are never run.
export async function certifyPack(pack:LanguageConfigJSON,rich:string,structural:string){
  const id=pack.id, manifest=blockRegistry.get(id);
  if(!manifest)throw Error('Missing manifest for '+id);
  const backend=grammarKind(pack);
  const issues:string[]=[];
  const words=languageWords(id);
  const keywords=coverage(words,new Set(words.filter(word=>tokenize(word,pack).some(t=>t.cls==='tk-k'&&t.text===word))));
  const specs=[...manifest.required_blocks,...manifest.custom_block_specs,...manifest.feature_specs];
  const names=unique([...specs.flatMap(s=>s.node_kinds),...manifest.call_kinds]);
  const kinds=backend==='compiler'?new Set(Object.keys((await import('typescript')).SyntaxKind)):grammarKinds(manifest.grammar);
  const bindings=coverage(names,kinds??new Set());
  if(!words.length||!kinds||!['tree-sitter','compiler'].includes(backend))issues.push('Missing keyword list or full grammar provider');
  const custom=new Set<string>(),features=new Set<string>(),nodes=new Set<string>();
  const more=extras['./modules/'+id+'/certification.json'];
  if(!more?.length)issues.push('Missing pack fixtures');
  const fixtures=[rich,structural,...more??[]].map((source,i)=>{
    const path=i===0&&id==='typescript'?'view.tsx':'fixture'+i+'.'+pack.fileExtension;
    const parsed=parseCode(source,pack,undefined,undefined,{path,strict_manifest:true});
    const r=parsed.report;
    if(r.missing_required.length||r.tier==='FallbackLexical'||!r.main_blocks.length)
      issues.push(path+' '+r.diagnostics.join(' '));
    for(const group of [r.main_blocks,...r.udf_block_threads.map(t=>t.blocks)]){
      const ids=new Set(group.map(b=>b.symbol_id));
      for(const b of group){
        if(b.thread_id!==group[0].thread_id||(b.parent_id&&!ids.has(b.parent_id))||
           (b.role==='UserDefinedFunction'&&(b.thread_kind!=='UdfThread'||b.parent_id||group[0]!==b)))
          issues.push(path+' invalid thread for '+b.symbol_id);
        nodes.add(b.node_kind);
        if(typeof b.role==='object')custom.add(roleName(b.role));
        for(const f of b.features){features.add(f.id);nodes.add(f.node_kind);}
      }
    }
    const blocks:string[]=[];
    const values:string[]=[];
    if(parsed.prog)walkStmts(parsed.prog,s=>{
      blocks.push(s.kind==='custom'?s.block:s.kind);
      for(const input of exprsOf(s))walkExpr(input,e=>{if(e.k==='custom')values.push(e.block);});
    });
    return {path,threads:r.udf_block_threads.length,lowered:unique(blocks),customValues:unique(values),readerError:parsed.error?.msg};
  });
  const roles=coverage(manifest.custom_block_specs.map(s=>roleName(s.role)),custom);
  const annotations=coverage(manifest.feature_specs.map(f=>f.id),features);
  for(const [label,result] of Object.entries({keywords,bindings,roles,annotations})){
    if(result.missing.length)issues.push(label+' missing '+result.missing.join(', '));
  }
  const invalid=parseCode('((((',pack,undefined,undefined,{strict_manifest:true});
  if(!invalid.report.missing_required.includes('ModuleScope')||!invalid.error)issues.push('Malformed source accepted');
  const roundTrips=Object.entries(samples).map(([name,program])=>{
    try{
      const render=(p:Stmt[])=>generate(p,pack,{hasMain:true}).lines.map(l=>l.text).join('\n');
      const source=render(program);
      const parsed=parseCode(source,pack);
      if(!parsed.prog)throw Error(parsed.error?.msg??'No program');
      const trace=runProgram(parsed.prog,100,simLookup,[],false,undefined,undefined,pack.collections,undefined,id);
      const output=trace[trace.length-1]?.output;
      if(output?.length!==1||output[0]!=='42'||trace.some(s=>/Skipped |not simulated|Native Run/.test(s.label)))
        throw Error('Incomplete execution or unexpected output '+JSON.stringify(output));
      const regenerated=render(parsed.prog);
      const back=parseCode(regenerated,pack);
      if(!back.prog)throw Error(back.error?.msg??'Regeneration failed');
      const replay=runProgram(back.prog,100,simLookup,[],false,undefined,undefined,pack.collections,undefined,id);
      if(JSON.stringify(replay[replay.length-1]?.output)!==JSON.stringify(output))throw Error('Output changed on regeneration');
      return {name,output,stableSource:source===regenerated};
    }catch(error){
      issues.push(name+' '+String(error));
      return {name,error:String(error)};
    }
  });
  const defs=pack.customBlocks??[];
  const simulator:string[]=[],native:string[]=[],unclassified:string[]=[];
  for(const d of defs){
    const info=simLookup(id+'.'+d.id);
    (info?.nativeOnly?native:info?.sim?simulator:unclassified).push(d.id);
  }
  return {id,backend,keywords,bindings,roles,annotations,observedNodeKinds:coverage(names,nodes),
    definitions:{simulator,native,unclassified},fixtures,roundTrips,issues,passed:issues.length===0};
}
