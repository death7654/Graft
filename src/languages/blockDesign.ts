import type {CustomBlockDef,LanguageConfigJSON} from '../types';
import {validatePack} from './pack';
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

