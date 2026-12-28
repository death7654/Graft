import type {Stmt} from '../types';

export type Block=Extract<Stmt,{kind:'custom'}>;
export type Method={block:Block;params:string[]};
export type Instance={fields:Set<string>;methods:Map<string,Method>;destructors:Block[]};

export function objectLayout(name:string,classes:Map<string,Block>){
  const chain:Block[]=[];
  const seen=new Set<string>();
  for(let type=name;type;){
    if(seen.has(type))throw Error('Inheritance cycle at '+type);
    seen.add(type);
    const definition=classes.get(type);
    if(!definition)throw Error('No class definition for '+type);
    chain.unshift(definition);
    type=definition.fields.base;
  }
  const instance:Instance={fields:new Set(),methods:new Map(),destructors:[]};
  const layers=chain.map(definition=>{
    const fields:Block[]=[];
    let constructor:Block|undefined;
    const signatures=new Set<string>();
    for(const part of definition.bodies.body??[]){
      if(part.kind!=='custom')throw Error('Use Native Run for this class body');
      const f=part.fields;
      switch(part.block){
        case 'cpp.access':case 'cpp.alias_type':break;
        case 'cpp.member':case 'java.field':case 'csharp.property':case 'c.int_field':case 'rust.int_field':
          fields.push(part);break;
        case 'cpp.default_constructor':constructor=part;break;
        case 'cpp.destructor':instance.destructors.unshift(part);break;
        case 'cpp.method':{
          const match=/\b(\w+)\s*\(([^()]*)\)\s*(?:const)?$/.exec(f.signature);
          if(!match||signatures.has(match[1]))throw Error('Use Native Run for overloaded or complex methods');
          const params=match[2].trim()?match[2].split(',').map(s=>{
            const p=/^\s*(?:int|double|float|bool|long|std::string)\s+(\w+)\s*$/.exec(s);
            if(!p)throw Error('Use Native Run for this parameter type');
            return p[1];
          }):[];
          signatures.add(match[1]);instance.methods.set(match[1],{block:part,params});break;
        }
        default:throw Error('Use Native Run for '+part.block);
      }
    }
    return {fields,constructor};
  });
  return {instance,layers};
}
