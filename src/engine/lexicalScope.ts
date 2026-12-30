import type {Stmt} from '../types';

type Definition=Extract<Stmt,{kind:'function'}>;

// The parent is the defining environment, never the calling environment.
// Each invocation owns its own parameters, declarations and nested functions.
export class LexicalScope<T> {
  readonly locals=new Map<string,T>();
  readonly functions=new Map<string,Definition[]>();
  private readonly spaces=new Map<string,LexicalScope<T>>();

  namespace(name:string){
    let space=this.spaces.get(name);
    if(!space){
      space=new LexicalScope<T>(name,this);
      this.spaces.set(name,space);
    }
    return space;
  }

  constructor(readonly label:string,readonly parent?:LexicalScope<T>,body:Stmt[]=[]){
    for(const stmt of body)if(stmt.kind==='function')this.define(stmt);
  }

  define(fn:Definition){
    const definitions=this.functions.get(fn.name);
    if(definitions)definitions.push(fn);
    else this.functions.set(fn.name,[fn]);
  }

  owner(name:string):LexicalScope<T>|undefined{
    for(let scope:LexicalScope<T>|undefined=this;scope;scope=scope.parent)
      if(scope.locals.has(name))return scope;
  }

  private qualified(name:string){
    const separator=name.indexOf('::');
    if(separator<0)return;
    const prefix=name.slice(0,separator);
    for(let scope:LexicalScope<T>|undefined=this;scope;scope=scope.parent){
      const space=scope.spaces.get(prefix);
      if(space)return {space,member:name.slice(separator+2)};
    }
  }

  lookup(name:string,arity=1){
    function select(scope:LexicalScope<T>,definitions:Definition[]){
      if(definitions.length===1)return {fn:definitions[0],scope};
      const matches=definitions.filter(fn=>fn.params.length===arity);
      if(!matches.length)throw Error('No overload of '+name+' accepts '+arity+' argument(s).');
      if(matches.length>1)throw Error('Ambiguous overload of '+name+' with '+arity+' argument(s). Use Native Run for type-based resolution.');
      return {fn:matches[0],scope};
    }
    const qualified=this.qualified(name);
    if(qualified){
      const fn=qualified.space.functions.get(qualified.member);
      return fn?select(qualified.space,fn):undefined;
    }
    for(let scope:LexicalScope<T>|undefined=this;scope;scope=scope.parent){
      const fn=scope.functions.get(name);
      if(fn)return select(scope,fn);
    }
  }

  get(name:string){
    const q=this.qualified(name);
    return q?q.space.locals.get(q.member):this.owner(name)?.locals.get(name);
  }
  has(name:string){return this.get(name)!==undefined;}
  set(name:string,value:T){this.locals.set(name,value);}
  update(name:string,value:T){
    const q=this.qualified(name);
    if(q)q.space.set(q.member,value);
    else (this.owner(name)??this).set(name,value);
  }
  delete(name:string){this.locals.delete(name);}

  *visible():Generator<[string,T,string]>{
    const seen=new Set<string>();
    for(let scope:LexicalScope<T>|undefined=this;scope;scope=scope.parent){
      for(const [name,value] of scope.locals){
        if(seen.has(name))continue;
        seen.add(name);
        yield [name,value,scope.label];
      }
      for(const [prefix,space] of scope.spaces)for(const [key,value] of space.locals){
        const name=prefix+'::'+key;
        if(seen.has(name))continue;
        seen.add(name);
        yield [name,value,space.label];
      }
    }
  }
}
