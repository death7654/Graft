import {spanLookup} from './spanLookup';
import {reconcile,type IdentityIndex} from './sourceIdentity';
import {analyzeSyntax} from './semantic';
import {expressionIndex} from './expressionIndex';
import type {Node} from 'web-tree-sitter';
import type {LanguageConfigJSON,Stmt} from '../types';
import {walkStmts} from '../types/ast';
import {parseCode,type SourceRange} from './dynamic';
import type {ParseOptions} from './presence';
import type {SyntaxSession} from './syntax';

export type Span={start:number;end:number;byteStart:number;byteEnd:number};
export type ConcreteNode=Span & {kind:string;parent:number};
export type SourceIssue={
  severity:'Unsupported'|'Error'|'Warning'|'Info';
  message:string;
  span?:Span;
  blockId?:string;
};
export type Occurrence={id:string;statement:Stmt;span?:Span};

// Tree-sitter WASM and JS strings use UTF-16. Only scalar boundaries are editable.
function byteIndex(text:string){
  const offsets=new Uint32Array(text.length+1);
  let bytes=0;
  for(let i=0;i<text.length;i++){
    const cp=text.codePointAt(i)!;
    bytes+=cp<128?1:cp<2048?2:cp<65536?3:4;
    if(cp>65535)offsets[++i]=0xffffffff;
    offsets[i+1]=bytes;
  }
  return (start:number,end:number):Span=>{
    if(start<0||end<start||end>text.length||offsets[start]===0xffffffff||offsets[end]===0xffffffff)
      throw Error('Invalid source boundary');
    return {start,end,byteStart:offsets[start],byteEnd:offsets[end]};
  };
}

function concrete(root:Node,span:ReturnType<typeof byteIndex>){
  const cursor=root.walk();
  const nodes:ConcreteNode[]=[];
  let parent=-1;
  try{
    for(;;){
      nodes.push({parent,kind:cursor.nodeType,...span(cursor.startIndex,cursor.endIndex)});
      if(cursor.gotoFirstChild()){parent=nodes.length-1;continue;}
      while(!cursor.gotoNextSibling()){
        if(!cursor.gotoParent())return nodes;
        parent=nodes[parent].parent;
      }
    }
  }finally{cursor.delete();}
}

export function sourceIR(text:string,lang:LanguageConfigJSON,options:ParseOptions={},session?:SyntaxSession,previous:IdentityIndex=[]){
  const span=byteIndex(text);
  const ranges=new Map<string,SourceRange>();
  let cst:ConcreteNode[]=[];
  let masked=text;
  const parsed=parseCode(text,lang,ranges,session,options,root=>{cst=concrete(root,span);},
    (kind,parent,start,end)=>cst.push({kind,parent,...span(start,end)})-1,
    code=>{if(code.length===text.length)masked=code;});
  const path=parsed.report.normalized_path;
  const issues:SourceIssue[]=parsed.report.diagnostics.map(message=>({severity:'Warning',message}));
  if(parsed.error)issues.push({severity:'Error',message:parsed.error.msg});
  if(!cst.length)issues.push({severity:'Unsupported',message:'Concrete syntax unavailable for '+lang.id});
  const byId=new Map<string,Occurrence>();
  const byStatement=new Map<string,Occurrence>();
  const candidates:{key:string;label:string;kind:string;statement:Stmt;range?:SourceRange;location?:Span}[]=[];
  walkStmts(parsed.prog??[],statement=>{
    const range=ranges.get(statement.id);
    const location=range&&span(range.start,range.end);
    const kind=statement.kind==='custom'?statement.block:statement.kind;
    const name='name' in statement?statement.name:'';
    const key=JSON.stringify([lang.id,path,kind,name]);
    const label=range?text.slice(range.start,Math.min(range.end,range.start+256)).split(/\r?\n/,1)[0].trim():'';
    candidates.push({key,label,kind,statement,range,location});
  });
  const identity=reconcile(candidates,previous);
  candidates.forEach(({key,kind,statement,range,location},i)=>{
    const ordinal=identity[i].ordinal;
    const id=key+'#'+ordinal;
    const item={id,statement,span:location};
    byId.set(id,item);
    byStatement.set(statement.id,item);
    if(!location||statement.kind==='custom'&&/\.(code|wrap|native_unit)$/.test(kind)){
      issues.push({severity:'Unsupported',blockId:id,span:location,
        message:location?'Native syntax preserved at line '+range!.line:'No exact source mapping for '+kind});
    }
  });
  const unsupported=new Set(issues.flatMap(i=>i.severity==='Unsupported'&&i.blockId?[i.blockId]:[]));
  const expressions=expressionIndex(text,cst,byStatement,lang);
  if(cst.length)for(const [blockId,count] of expressions.incomplete){
    if(unsupported.has(blockId))continue;
    const owner=byId.get(blockId)!;
    const line=ranges.get(owner.statement.id)?.line;
    issues.push({severity:'Info',blockId,span:owner.span,
      message:'Line '+line+' has '+count+' expression'+(count===1?'':'s')+
        ' without an exact source range. Review generated code for edits here.'});
  }
  // Optional guidance must never prevent a valid program from opening.
  let facts:ReturnType<typeof analyzeSyntax>=[];
  try{facts=analyzeSyntax(lang.id,text,cst,span);}
  catch(error){
    const message='Semantic guidance unavailable for '+lang.id+': '+String(error);
    issues.push({severity:'Warning',message});
    parsed.report.diagnostics.push(message);
  }
  return {
    parsed,cst,issues,byId,byStatement,ranges,unsupported,identity,masked,
    facts,factsAtByte:spanLookup(facts,fact=>fact.span),
    expressions,
    atByte:spanLookup([...byId.values()],item=>item.span),
    serialize:()=>({version:2 as const,language:lang.id,path,text,ordinals:identity.map(a=>a.ordinal)})
  };
}

export type SourceRecord=ReturnType<ReturnType<typeof sourceIR>['serialize']>;

export function restoreSource(record:unknown,lang:LanguageConfigJSON){
  if(!record||typeof record!=='object'||!('text' in record)||typeof record.text!=='string'||
     !('path' in record)||typeof record.path!=='string')throw Error('Invalid source record');
  if('version' in record&&((record.version!==1&&record.version!==2)||!('language' in record)||record.language!==lang.id))
    throw Error('Incompatible source record');
  const options={path:record.path};
  const doc=sourceIR(record.text,lang,options);
  if(!('version' in record)||record.version!==2)return doc;
  if(!('ordinals' in record)||!Array.isArray(record.ordinals))throw Error('Missing source identities');
  const ids=record.ordinals;
  if(ids.length!==doc.identity.length)return doc; // grammar changed, rebuild mappings
  const seen=new Set<string>();
  const previous=doc.identity.map((a,i)=>{
    const ordinal:unknown=ids[i];
    if(typeof ordinal!=='number'||!Number.isSafeInteger(ordinal)||ordinal<0||ordinal>0xffffffff)
      throw Error('Invalid source identity');
    const id=a.key+'#'+ordinal;
    if(seen.has(id))throw Error('Duplicate source identity');
    seen.add(id);
    return {...a,ordinal};
  });
  if(previous.every((a,i)=>a.ordinal===doc.identity[i].ordinal))return doc;
  return sourceIR(record.text,lang,options,undefined,previous);
}
