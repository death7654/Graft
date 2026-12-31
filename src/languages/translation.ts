import {portableAssignment} from './lowering';
import type {LanguageConfigJSON,Stmt} from '../types';
import {exprsOf,walkExpr,walkStmts} from '../types/ast';
import {ownDef} from './generator';
import {floorRemainder} from './numericPolicy';

type Pack=LanguageConfigJSON;
export type TranslationIssue={code:string; severity:'blocked'|'review'; message:string; ids:string[]};

export function translationIssues(program:Stmt[],source:Pack,target:Pack,checkLocal=false):TranslationIssue[]{
  if(!checkLocal&&source.id===target.id)return [];
  const groups=new Map<string,TranslationIssue>();
  const lists=new Set<string>();
  const functions=new Set<string>();
  const assignments:Extract<Stmt,{kind:'set'}>[]=[];
  function issue(id:string,code:string,message:string,severity:TranslationIssue['severity']='review'){
    const group=groups.get(code)??{code,severity,message,ids:[] as string[]};
    if(group.ids[group.ids.length-1]!==id)group.ids.push(id);
    groups.set(code,group);
  }
  function custom(id:string,key:string,value:boolean){
    const def=ownDef(target,key);
    if(!def||(def.shape==='value')!==value){
      issue(id,'unsupported:'+key,key+' has no matching '+target.name+' block. Rewrite it before running.','blocked');
    }
  }
  walkStmts(program,s=>{
    if(s.kind==='function')functions.add(s.name);
    if(s.kind==='push')lists.add(s.name);
    if(s.kind==='set'&&s.value.k==='var')assignments.push(s);
    if(s.kind==='custom'){
      if(!portableAssignment(s,target.id))custom(s.id,s.block,false);
      for(const binding of ownDef(source,s.block)?.defines??[]){
        if(binding.type==='list')lists.add(s.fields[binding.arg]);
      }
    }
    if(s.kind==='for'&&s.iterable&&target.id!=='python')
      issue(s.id,'iterable','Rewrite Python iteration with a supported collection loop.','blocked');
  });
  function call(id:string,name:string){
    if(!functions.has(name))issue(id,'external:'+name,'Check the import and signature of '+name+' in '+target.name+'.');
  }
  walkStmts(program,s=>{
    if(s.kind==='invoke')call(s.id,s.name);
    if(s.kind==='function'&&s.rust&&target.id!=='rust')
      issue(s.id,'signature','Check Rust parameter types, reference ownership and return type in the generated signature.');
    for(const expr of exprsOf(s))walkExpr(expr,e=>{
      if(e.k==='call')call(s.id,e.name);
      if(e.k==='custom')custom(s.id,e.block,true);
      if(e.k==='idx'&&source.collections?.negativeIndex!==target.collections?.negativeIndex&&
        (e.b.k!=='num'||e.b.v<0))
        issue(s.id,'index','Negative indices may change meaning. Check bounds or use length minus an offset.');
      if(e.k==='len'&&e.a.k==='str'&&/[^\x00-\x7f]/.test(e.a.v))
        issue(s.id,'unicode','Text length may count bytes, code units or characters. Check non-ASCII inputs.');
      if(e.k!=='bin')return;
      if((e.op==='/'||e.op==='%')&&e.b.k==='num'&&e.b.v===0)
        return issue(s.id,'zero','Replace the zero divisor or guard the operation.','blocked');
      if(e.op==='%'&&floorRemainder(source.id)!==floorRemainder(target.id)){
        const fixed=e.a.k==='num'&&e.b.k==='num'&&e.b.v!==0&&
          (Math.sign(e.a.v)===Math.sign(e.b.v)||e.a.v%e.b.v===0);
        if(!fixed)issue(s.id,'remainder','With opposite signs, a nonzero remainder follows the '+(floorRemainder(target.id)?'divisor':'dividend')+' in '+target.name+'. Test -5 and 3.');
      }
    });
  });
  const a=source.collections?.assignment,b=target.collections?.assignment;
  if(a&&b&&a!==b)for(const s of assignments){
    if(s.value.k==='var'&&lists.has(s.value.n))
      issue(s.id,'assignment','Collection assignment changes from '+a+' to '+b+'. Check mutations and later reads.');
  }
  return [...groups.values()].sort((a,b)=>Number(b.severity==='blocked')-Number(a.severity==='blocked'));
}
