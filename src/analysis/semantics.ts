import type {Expr,Stmt} from '../types';
import {exprsOf,subBlocks,subExprs} from '../types/ast';

type ValueType='number'|'text'|'list'|'boolean'|'unknown';
type Environment=Map<string,ValueType>;
export type Finding={block:string;message:string;scope:string};
export type Analysis={issues:Finding[];bindings:{block:string;name:string;type:ValueType;scope:string}[]};
const cache=new WeakMap<Stmt[],Analysis>();

/** Conservative checks for portable blocks. Pack-specific operations are opaque. */
export function analyzeBlocks(program:Stmt[]):Analysis{
  const cached=cache.get(program);
  if(cached)return cached;
  const result:Analysis={issues:[],bindings:[]};
  const functions=new Map<string,number>();
  for(const s of program)if(s.kind==='function'){
    if(functions.has(s.name))functions.set(s.name,-1);
    else functions.set(s.name,s.params.length);
  }
  function visit(body:Stmt[],env:Environment,scope:string,loop:boolean){
    let exited=false;
    for(const s of body){
      const warn=(message:string)=>result.issues.push({block:s.id,message,scope});
      if(exited){warn('This block follows an unconditional exit. Move it before the exit if it should run.');break;}
      const call=(name:string,n:number)=>{
        const arity=functions.get(name);
        if(arity!==undefined&&arity>=0&&arity!==n)warn(name+' expects '+arity+' arguments but receives '+n+'. Check its definition.');
      };
      function infer(e:Expr):ValueType{
        if(e.k==='var')return env.get(e.n)??'unknown';
        if(e.k==='str')return 'text';
        if(e.k==='num')return 'number';
        const [a,b]=subExprs(e).map(infer);
        if(e.k==='call')call(e.name,e.args.length);
        if(e.k==='len'){
          if(a==='number'||a==='boolean')warn('Length expects text or a list. Check the input type.');
          return 'number';
        }
        if(e.k==='idx'&&b==='text')warn('A portable list index needs a number. Convert the text first.');
        if(e.k==='not')return 'boolean';
        if(e.k==='bin'){
          if(['and','or','<','>','<=','>=','==','!='].includes(e.op))return 'boolean';
          if(['/','%'].includes(e.op)&&e.b.k==='num'&&e.b.v===0)warn('The divisor is zero. Check it before dividing or taking a remainder.');
          if(e.op==='+'&&a==='text'&&b==='text')return 'text';
          if(a==='number'&&b==='number')return 'number';
          if(a==='text'||b==='text')warn('Text arithmetic varies by language. Convert values explicitly for portability.');
        }
        return 'unknown';
      }
      const [value]=exprsOf(s).map(infer);
      if(s.kind==='invoke')call(s.name,s.args.length);
      if(s.kind==='break'||s.kind==='continue'){
        if(!loop)warn('This control block needs an enclosing loop.');
        exited=true;
      }
      if(s.kind==='return'){
        if(!scope)warn('Place this return inside a function.');
        exited=true;
      }
      if(s.kind==='set'||s.kind==='change'||s.kind==='push'){
        const type=s.kind==='push'?'list':s.kind==='set'?value:env.get(s.name)==='number'&&value==='number'?'number':'unknown';
        const old=env.get(s.name);
        if(old&&old!=='unknown'&&type!=='unknown'&&old!==type)warn(s.name+' changes from '+old+' to '+type+'. Use separate names for statically typed targets.');
        env.set(s.name,type);
        result.bindings.push({block:s.id,scope,name:s.name,type});
      }
      if(s.kind==='function'){
        visit(s.body,new Map(s.params.map(p=>[p,'unknown' as const])),s.name,false);
      }else if(s.kind==='if'){
        const yes=new Map(env),no=new Map(env);
        visit(s.body,yes,scope,loop);visit(s.orelse??[],no,scope,loop);
        for(const [name,t] of yes)env.set(name,no.get(name)===t?t:'unknown');
      }else if(s.kind==='custom'){
        for(const nested of subBlocks(s))visit(nested,new Map(env),scope,loop);
        env.clear();
      }else if('body' in s){
        const inner=new Map(env);
        if(s.kind==='for')inner.set(s.name,'number');
        visit(s.body,inner,scope,true);
        for(const [name,t] of env)if(inner.get(name)!==t)env.set(name,'unknown');
      }
    }
  }
  visit(program,new Map(),'',false);
  cache.set(program,result);
  return result;
}
