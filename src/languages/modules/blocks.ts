import type { CustomArg, CustomBlockDef } from '../../types';

// Identifiers are editable fields, expressions accept nested blocks.
export function idiom(id: string, open: string, tip: string, close?: string, topLevel = false): CustomBlockDef {
  const args: CustomArg[] = Array.from(open.matchAll(/\{(\w+)\}/g), ([, name]) =>
    name === 'value' ? { name, kind: 'input' } : { name, kind: 'name', default: name });
  if (close !== undefined) args.push({ name: 'body', kind: 'body' });
  return { id, category: 'idioms', nativeOnly: true, topLevel, args,
    shape: close === undefined ? 'statement' : 'container',
    message: open + (close === undefined ? '' : ' {body} ' + close),
    code: { open, close }, tooltip: tip + ' Use Native Run to execute this block.' };
}

export function executable(sim:NonNullable<CustomBlockDef['sim']>,id:string,open:string,tip:string,close?:string,topLevel=false):CustomBlockDef {
  const block=idiom(id,open,tip,close,topLevel);
  const args=block.args?.filter((a,i,all)=>all.findIndex(b=>b.name===a.name)===i);
  return {...block,nativeOnly:false,sim,tooltip:tip,
    message:sim==='construct'&&open.includes('new ')?'new {type} named {name}':block.message,
    args:args?.map((a):CustomArg=>['count','position'].includes(a.name)?
      {name:a.name,kind:'input',inputType:'int',default:a.name==='position'?1:0}:a)};
}

export const memberRead=(separator:string):CustomBlockDef=>({
  id:'member_read',shape:'value',category:'idioms',sim:'member_read',
  message:'read {object}'+separator+'{field}',code:{open:'{object}'+separator+'{field}'},
  args:[{name:'object',kind:'name',default:'item'},{name:'field',kind:'name',default:'value'}]
});
