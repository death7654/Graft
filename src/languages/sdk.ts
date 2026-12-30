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
    const nodes=tree.rootNode.namedChildren;
    let allowed:Set<string>|undefined;
    for(const stmt of nodes){
      if(stmt?.type!=='expression_statement'||!/^__all__\b/.test(stmt.text))continue;
      const assignment=stmt.firstNamedChild;
      const value=assignment?.childForFieldName('right');
      if(allowed||assignment?.type!=='assignment'||!value||!['list','tuple'].includes(value.type))
        throw Error('Use a single literal __all__ list or tuple to select public functions.');
      allowed=new Set();
      for(const item of value.namedChildren){
        if(item?.type==='comment')continue;
        const name=/^['"]([A-Za-z_]\w*)['"]$/.exec(item?.text??'')?.[1];
        if(!name)throw Error('Only literal names in __all__ can be inspected safely.');
        allowed.add(name);
      }
    }
    for (const node of nodes) {
      const fn=node?.type==='decorated_definition'?node.childForFieldName('definition'):node;
      if (fn?.type!=='function_definition' || fn.firstChild?.type==='async') continue;
      const name=fn.childForFieldName('name')?.text;
      const params=fn.childForFieldName('parameters')?.namedChildren;
      if (!name || !/^[a-zA-Z_]\w*$/.test(name) || (allowed?!allowed.has(name):name.startsWith('_')) || !params) continue;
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

import {apiFiles} from './apiFiles';
export {apiFiles};
import {scriptSignatures} from './scriptApi';
export type Signature={name:string;params:string[];output:string;signature:string};

export function libraryApi(language:string,filename:string,source:string):Extension {
  if(source.length>2_000_000)throw Error('Choose a smaller API declaration file (up to 2 million characters).');
  const file=filename.split(/[\\/]/).pop()!;
  const module=file.replace(/(?:\.d)?\.[a-z]+$/i,'');
  if(language==='python') return pythonApi(source,module);
  if(!apiFiles[language]||!/^[A-Za-z_]\w*$/.test(module)||!/^[\w.]+$/.test(file)) throw Error('Choose a supported library with an identifier as its basename.');
  const header=language==='c'||language==='cpp';
  const signatures:Signature[]=[];
  if(!header)signatures.push(...scriptSignatures(file,source));
  else {
    const tree=treeOf(source,{grammar:language});
    if(!tree) throw Error('Grammar unavailable for '+language);
    try {
      if(tree.rootNode.hasError)throw Error('Fix syntax errors before discovering functions.');
      const pending=tree.rootNode.namedChildren.map(node=>({node,prefix:''}));
      for(let i=0;i<pending.length;i++) {
        const {node,prefix}=pending[i];
        if(!node)continue;
        if(language==='cpp'&&node.type==='namespace_definition'){
          const space=node.childForFieldName('name')?.text;
          const body=node.childForFieldName('body');
          if(space&&body&&/^[A-Za-z_]\w*$/.test(space))pending.push({node:body,prefix:prefix+space+'::'});
          continue;
        }
        if(['preproc_ifdef','preproc_if','linkage_specification','declaration_list'].includes(node.type)) {
          for(const child of node.namedChildren)pending.push({node:child,prefix});
          continue;
        }
        if(node.type==='declaration'||node.type==='function_definition') {
          if(node.namedChildren.some(child=>child?.type==='storage_class_specifier'&&child.text==='static'))continue;
          const decl=node.childForFieldName('declarator');
          if(decl?.type!=='function_declarator')continue;
          const name=decl.childForFieldName('declarator')?.text;
          const list=decl.childForFieldName('parameters');
          const output=node.childForFieldName('type')?.text;
          if(!name||!list||!output||!['int','float','double','void','bool'].includes(output))continue;
          const params=list.text==='(void)'?[]:list.namedChildren.map(x=>x?.type==='parameter_declaration'&&
            /^(int|float|double|bool)$/.test(x.childForFieldName('type')?.text??'')?x.childForFieldName('declarator')?.text??'':'');
          signatures.push({name:prefix+name,params,output,signature:node.text.split('{')[0].trim()});
        }
      }
    } finally {tree.delete();}
  }
  const id='api_'+module;
  const names=new Set<string>(),duplicates=new Set<string>();
  for(const s of signatures) {if(names.has(s.name))duplicates.add(s.name);names.add(s.name);}
  const blocks:CustomBlockDef[]=[];
  for(const {name,params,output,signature} of signatures) {
    if(duplicates.has(name)||![...name.split('::'),...params].every(x=>/^[a-zA-Z_]\w*$/.test(x)))continue;
    const args=params.map((_,i)=>({kind:'input' as const,name:'arg'+i}));
    const call=(header?'':module+'.')+name;
    const statement=output==='void';
    const need=header?'#include "'+file+'"':file.endsWith('.mjs')?'import * as '+module+' from "./'+file+'";':
      'const '+module+' = require("./'+(language==='javascript'?file:module)+'");';
    blocks.push({id:id+'_'+name.replace(/::/g,'__'),category:id,shape:statement?'statement':'value',nativeOnly:true,args,
      message:call+' '+args.map((a,i)=>params[i]+' {'+a.name+'}').join(' '),
      tooltip:signature.slice(0,240)+' Use Native Run with the library available.',
      needs:[need],code:{open:call+'('+args.map(a=>'{'+a.name+'}').join(', ')+')'+(statement?';':'')},
      valueType:output==='string'?'str':['float','double','number'].includes(output)?'float':'int'});
  }
  if(!blocks.length)throw Error('No supported public functions with simple named arguments were found.');
  return {api:1,id,name:module,language,blocks};
}

export {designBlock} from './blockDesign';
export type {SemanticExtension,SemanticFact,SemanticPayloads} from './semantic';
export type {CompilerCapture} from './syntax';
export {semanticLanguages} from './semantic';
