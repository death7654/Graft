import type {CustomBlockDef,LanguageConfigJSON} from '../types';
import { PACK_SCHEMA_VERSION,validatePack } from './pack';
export {PACK_SCHEMA_VERSION};
import { grammarKind,hasGrammar,syntaxOf,treeOf } from './syntax';

export interface Extension {
  api:1;
  language:string;
  id:string;
  name:string;
  blocks:CustomBlockDef[];
}

export function extendPack(pack:LanguageConfigJSON, extension:Extension) {
  if (extension.api!==1 || extension.language!==pack.id) throw Error('Incompatible language or extension API.');
  if (!/^[a-zA-Z_]\w*$/.test(extension.id) || !extension.blocks.length) throw Error('Provide an extension ID and at least one block.');
  const category={id:extension.id,name:extension.name,colour:178,blocks:extension.blocks.map(b=>b.id)};
  const result=validatePack({...pack,categories:[...pack.categories,category],
    customBlocks:[...(pack.customBlocks??[]),...extension.blocks.map(b=>({...b,category:category.id}))]});
  if (!result.pack) throw Error(result.errors.join('\n'));
  return result.pack;
}

import {blockRegistry} from './contracts';
export function capabilities(pack:LanguageConfigJSON) {
  const blocks=pack.customBlocks??[];
  return {id:pack.id,version:pack.version,schema_version:pack.schema_version??1,manifest:blockRegistry.get(pack.id),extensions:[pack.fileExtension,...pack.extensions??[]],
    checker:grammarKind(pack),grammar:hasGrammar(pack)?syntaxOf(pack)?.grammar:null,modules:!!pack.modules,
    blocks:blocks.length,nativeOnly:blocks.filter(b=>b.nativeOnly||b.dynamic).length};
}

// Inspect source only. Never import Python code, evaluate defaults, or run decorators.
export function pythonApi(source:string,module:string):Extension {
  if (!/^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*$/.test(module)) throw Error('Enter an importable Python module name.');
  const tree=treeOf(source,{grammar:'python'});
  if (!tree) throw Error('Python grammar is unavailable.');
  try {
    if (tree.rootNode.hasError) throw Error('Fix Python syntax before creating API blocks.');
    const blocks:CustomBlockDef[]=[];
    const id='api_'+module.replace(/\./g,'_');
    for (const fn of tree.rootNode.namedChildren) {
      if (fn?.type!=='function_definition' || fn.firstChild?.type==='async') continue;
      const name=fn.childForFieldName('name')?.text;
      const params=fn.childForFieldName('parameters')?.namedChildren;
      if (!name || !/^[a-zA-Z]\w*$/.test(name) || !params) continue;
      const fields=params.map(p=>p?.type==='identifier'?p.text:p?.type==='typed_parameter'&&p.firstNamedChild?.type==='identifier'?p.firstNamedChild.text:'');
      if (fields.some(p=>!/^[a-zA-Z_]\w*$/.test(p))) continue;
      const args=fields.map((_,i)=>({kind:'input' as const,name:'arg'+i}));
      const call=module+'.'+name+'('+args.map(a=>'{'+a.name+'}').join(', ')+')';
      const output=fn.childForFieldName('return_type')?.text;
      blocks.push({id:id+'_'+name,category:id,shape:output==='None'?'statement':'value',
        message:module+'.'+name+' '+args.map((a,i)=>fields[i]+' {'+a.name+'}').join(' '),
        tooltip:fn.text.split('\n')[0].slice(0,240)+' Use Native Run with the module available.',
        nativeOnly:true,needs:['import '+module],code:{open:call},args,
        valueType:output==='str'?'str':output==='float'?'float':'int'});
    }
    if (!blocks.length) throw Error('No public, synchronous functions with simple required parameters found.');
    return {api:1,id,name:module,language:'python',blocks};
  } finally {tree.delete();}
}

export const apiFiles:Record<string,string>={python:'.py,.pyi',javascript:'.js,.cjs',c:'.h',cpp:'.h,.hpp',typescript:'.d.ts'};
export type Signature={name:string;params:string[];output:string;signature:string};

export function libraryApi(language:string,filename:string,source:string):Extension {
  const file=filename.split(/[\\/]/).pop()!;
  const module=file.replace(/(?:\.d)?\.[a-z]+$/i,'');
  if(language==='python') return pythonApi(source,module);
  if(!apiFiles[language]||!/^[A-Za-z_]\w*$/.test(module)||!/^[\w.]+$/.test(file)) throw Error('Choose a supported library with an identifier as its basename.');
  const header=language==='c'||language==='cpp';
  const signatures:Signature[]=[];
  if(language==='typescript') {
    // A strict declaration-only subset. Reject optional, rest and overloaded signatures.
    const declarations=source.replace(/\/\*[\s\S]*?\*\//g,'');
    for (const line of declarations.split(/\r?\n/)) {
      const m=/^\s*export\s+(?:declare\s+)?function\s+(\w+)\s*\(([^()]*)\)\s*:\s*(number|string|boolean|void)\s*;\s*$/.exec(line);
      if(!m)continue;
      const params=m[2].trim()?m[2].split(',').map(p=>p.trim()):[];
      if(params.some(p=>!/^[$A-Za-z_]\w*\s*:\s*(number|string|boolean)$/.test(p)))continue;
      signatures.push({name:m[1],params:params.map(p=>p.split(':')[0].trim()),output:m[3],signature:line.trim()});
    }
  } else {
    const tree=treeOf(source,{grammar:language});
    if(!tree) throw Error('Grammar unavailable for '+language);
    try {
      if(tree.rootNode.hasError)throw Error('Fix syntax errors before discovering functions.');
      const pending=[...tree.rootNode.namedChildren];
      for(let i=0;i<pending.length;i++) {
        const node=pending[i];
        if(!node)continue;
        if(header && ['preproc_ifdef','preproc_if','linkage_specification','declaration_list'].includes(node.type)) {
          pending.push(...node.namedChildren);continue;
        }
        if(header && node.type==='declaration') {
          const decl=node.childForFieldName('declarator');
          if(decl?.type!=='function_declarator')continue;
          const name=decl.childForFieldName('declarator')?.text;
          const list=decl.childForFieldName('parameters');
          const output=node.childForFieldName('type')?.text;
          if(!name||!list||!output||!['int','float','double','void','bool'].includes(output))continue;
          const params=list.text==='(void)'?[]:list.namedChildren.map(x=>x?.type==='parameter_declaration'&&
            /^(int|float|double|bool)$/.test(x.childForFieldName('type')?.text??'')?x.childForFieldName('declarator')?.text??'':'');
          signatures.push({name,params,output,signature:node.text});
        } else if(!header && node.type==='expression_statement') {
          const assign=node.firstNamedChild;
          if(assign?.type!=='assignment_expression')continue;
          const name=/^(?:module\.)?exports\.([A-Za-z_]\w*)$/.exec(assign.childForFieldName('left')?.text??'')?.[1];
          const fn=assign.childForFieldName('right');
          if(!name||!fn||!['function_expression','arrow_function'].includes(fn.type)||fn.firstChild?.type==='async')continue;
          const params=fn.childForFieldName('parameters')?.namedChildren.map(p=>p?.text??'')??[fn.childForFieldName('parameter')?.text??''];
          signatures.push({name,params,output:'number',signature:name+'('+params.join(', ')+')'});
        }
      }
    } finally {tree.delete();}
  }
  const id='api_'+module;
  const names=new Set<string>(),duplicates=new Set<string>();
  for(const s of signatures) {if(names.has(s.name))duplicates.add(s.name);names.add(s.name);}
  const blocks:CustomBlockDef[]=[];
  for(const {name,params,output,signature} of signatures) {
    if(duplicates.has(name)||![name,...params].every(x=>/^[a-zA-Z_]\w*$/.test(x)))continue;
    const args=params.map((_,i)=>({kind:'input' as const,name:'arg'+i}));
    const call=(header?'':module+'.')+name;
    const statement=output==='void';
    const need=header?'#include "'+file+'"':'const '+module+' = require("./'+module+'");';
    blocks.push({id:id+'_'+name,category:id,shape:statement?'statement':'value',nativeOnly:true,args,
      message:call+' '+args.map((a,i)=>params[i]+' {'+a.name+'}').join(' '),
      tooltip:signature.slice(0,240)+' Use Native Run with the library available.',
      needs:[need],code:{open:call+'('+args.map(a=>'{'+a.name+'}').join(', ')+')'+(statement?';':'')},
      valueType:output==='string'?'str':['float','double','number'].includes(output)?'float':'int'});
  }
  if(!blocks.length)throw Error('No supported public functions with simple named arguments were found.');
  return {api:1,id,name:module,language,blocks};
}

export function designBlock(pack:LanguageConfigJSON,id:string,label:string,shape:CustomBlockDef['shape'],template:string,close='',
  options:{tooltip?:string;simulation?:'native'|'print'|'assign'|'times';lesson?:CustomBlockDef['lesson']}={}){
  if(!/^[a-zA-Z_]\w*$/.test(id))throw Error('Use an identifier like draw_point.');
  if(!label.trim()||/[{}]/.test(label))throw Error('Give the block a plain text label.');
  if(!template.trim()||/[\r\n]/.test(template))throw Error('Enter one line of generated code.');
  const slots=[...new Set(Array.from(template.matchAll(/\{(\w+)\}/g),m=>m[1]))];
  if(slots.some(s=>s==='body'||!/^[A-Za-z_]\w*$/.test(s))||slots.length>16)throw Error('Use up to 16 named inputs. The body slot is automatic.');
  if(shape==='container'&&/\{\w+\}/.test(close))throw Error('Put inputs on the opening line.');
  const category='designed';
  const sim=options.simulation==='native'?undefined:options.simulation;
  const required={print:['value'],assign:['name','value'],times:['count','index']};
  if(sim && (shape!==(sim==='times'?'container':'statement') ||
      slots.length!==required[sim].length || required[sim].some(k=>!slots.includes(k))))
    throw Error('For '+sim+' use exactly '+required[sim].map(k=>'{'+k+'}').join(' ')+' with the matching block shape.');
  const args:NonNullable<CustomBlockDef['args']>=slots.map(name=>
    sim && (name==='name'||name==='index') ? {name,kind:'name',default:name==='name'?'x':'i'} : {name,kind:'input'});
  if(shape==='container')args.push({name:'body',kind:'body'});
  const block:CustomBlockDef={id,category,shape,nativeOnly:!sim,args,sim,
    tooltip:options.tooltip?.trim()||undefined,lesson:options.lesson,
    message:[label.trim(),...args.map(a=>'{'+a.name+'}')].join(' '),
    code:shape==='container'?{open:template,close}:{open:template}};
  const categories=pack.categories.some(c=>c.id===category)
    ?pack.categories.map(c=>c.id===category?{...c,blocks:[...c.blocks,id]}:c)
    :[...pack.categories,{id:category,name:'My blocks',colour:172,blocks:[id]}];
  const report=validatePack({...pack,categories,customBlocks:[...pack.customBlocks??[],block]});
  if(!report.pack)throw Error(report.errors.join('\n'));
  return report.pack;
}

export type {SemanticExtension,SemanticFact,SemanticPayloads} from './semantic';
export type {CompilerCapture} from './syntax';
export {semanticLanguages} from './semantic';
