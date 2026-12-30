import './rowsField';
import {languageWords} from '../../languages/highlight';
import {rustTypeBlocks,vectorSocket} from '../../languages/modules/rust/typeBlocks';
import * as Blockly from 'blockly';
import type { CategoryDef, CustomBlockDef, LanguageConfigJSON, VarType } from '../../types';

/** Turns the customBlocks of language packs into real Blockly blocks, and remembers which pack block each Blockly type came from. */
export interface Reg { key: string; type: string; pack: LanguageConfigJSON; def: CustomBlockDef; colour: number | string }
const byType = new Map<string, Reg>(); const byKey = new Map<string, Reg>(); let signature = '';

export const slug = (s: string) => s.replace(/[^A-Za-z0-9_]/g, '_');
export const typeFor = (packId: string, blockId: string) => `cb_${slug(packId)}__${slug(blockId)}`;
export const regByType = (t: string) => byType.get(t);
export const regByKey = (k: string) => byKey.get(k);

export const BUILTIN_COLOURS: Record<string, string> = { flow: '#445D86', vars: '#A34E32', math: '#196E63', io: '#795280' };
const hslHex = (h: number, s = 0.55, l = 0.5) => {
  const a = s * Math.min(l, 1 - l); const f = (n: number) => { const k = (n + h / 30) % 12; const c = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); return Math.round(255 * c).toString(16).padStart(2, '0'); };
  return `#${f(0)}${f(8)}${f(4)}`;
};
/** A pack colour (hue 0-360, or "#rrggbb") as a hex colour; the four built-in categories keep their Scratch-style colours. */
export const toHex = (c: number | string): string => (typeof c === 'number' ? hslHex(((c % 360) + 360) % 360) : /^#[0-9a-f]{6}$/i.test(c) ? c : '#888888');
export const categoryColour = (c: CategoryDef): string => BUILTIN_COLOURS[c.id] ?? toHex(c.colour);

const socket:Record<VarType,string>={int:'Number',float:'Number',str:'String',list:'Array'};
const argJson = (a: NonNullable<CustomBlockDef['args']>[number]): Record<string, unknown> => {
  switch (a.kind) {
    case 'input': return { type: 'input_value', name: a.name, ...(a.inputType?{check:socket[a.inputType]}:{}) };
    case 'body': return { type: 'input_statement', name: a.name };
    case 'number': return { type: 'field_number', name: a.name, value: Number(a.default ?? 0) || 0, precision: 1 };
    case 'dropdown': return { type: 'field_dropdown', name: a.name, options: (a.options ?? []).map((o) => [o, o]) };
    default: return { type: 'field_input', name: a.name, text: String(a.default ?? (a.kind === 'name' ? 'x' : '')) };
  }
};

const blockJson = (r: Reg): Record<string, unknown> => {
  const d = r.def; const order = [...d.message.matchAll(/\{(\w+)\}/g)].map((m) => m[1]); const args = d.args ?? [];
  let message0 = d.message.replace(/%/g, '%%').replace(/\{(\w+)\}/g, (_, k: string) => `%${order.indexOf(k) + 1}`);
  const args0 = order.map((k) => args.find((a) => a.name === k)).filter((a): a is NonNullable<typeof a> => !!a).map(a=>{
    if(d.sim==='list_nested' && a.name==='items') return {...argJson(a),type:'graft_rows'};
    if(r.key==='rust.typed_vec' && a.name==='vectorType') return vectorSocket;
    return d.sim==='list_repeat'&&a.name==='count'?{...argJson(a),min:0,max:10000}:argJson(a);
  });
  const words=languageWords(r.pack.id);
  if(d.dynamic&&words.length&&['code','wrap','native_unit'].includes(d.id)){
    const label=d.id==='wrap'?'scope':d.id==='native_unit'?'source':'expression';
    const options=[[label,'-'],...words.map(word=>[word,word])];
    message0='%1 '+(d.id==='wrap'?'%2 %3 %4':'%2');
    args0.unshift({type:'field_dropdown',name:'KEYWORD',options});
    if(r.pack.id==='rust'){
      message0='%1 %2 '+(d.id==='wrap'?'%3 %4 %5':'%3');
      args0.unshift({type:'field_dropdown',name:'VISIBILITY',options:[
        ['private','-'],['pub','pub'],['pub(crate)','pub(crate)'],['pub(super)','pub(super)'],['pub(self)','pub(self)']
      ]});
    }
  }
  return { type: r.type, message0, args0, colour: toHex(r.colour), tooltip: d.tooltip ?? '', inputsInline: d.shape !== 'container',
    ...(d.shape === 'value' ? { output: d.valueType?socket[d.valueType]:null } : { previousStatement: null, nextStatement: null }) };
};

// Exercise the same Blockly JSON builder in a disposable workspace before
// publishing a pack. Never replace the live type while probing it.
export function stagePackBlocks(packs:LanguageConfigJSON[],existing:LanguageConfigJSON[]){
  const replaced=new Set(packs.map(p=>p.id));
  const types=new Set<string>();
  for(const pack of existing)if(!replaced.has(pack.id))
    for(const def of pack.customBlocks??[])types.add(typeFor(pack.id,def.id));
  const probe='graft_install_probe';
  if(Blockly.Blocks[probe])throw Error('Block registration is busy.');
  const workspace=new Blockly.Workspace();
  Blockly.Events.disable();
  try{
    for(const pack of packs){
      const categories=new Map(pack.categories.map(c=>[c.id,c]));
      for(const def of pack.customBlocks??[]){
        const type=typeFor(pack.id,def.id);
        if(types.has(type))throw Error('Duplicate Blockly type '+type);
        types.add(type);
        const category=categories.get(def.category);
        const json=blockJson({key:pack.id+'.'+def.id,type:probe,pack,def,
          colour:def.colour??(category?categoryColour(category):200)});
        Blockly.Blocks[probe]={init(this:Blockly.Block){this.jsonInit(json);}};
        workspace.newBlock(probe).dispose(false);
      }
    }
  }finally{
    delete Blockly.Blocks[probe];
    try{workspace.dispose();}finally{Blockly.Events.enable();}
  }
}

/** Registers (or re-registers) the custom blocks of every pack. Returns true when any definition changed. */
export function registerPacks(packs: LanguageConfigJSON[]): boolean {
  const sig = JSON.stringify(packs.map((p) => [p.id, p.customBlocks, p.categories.map((c) => [c.id, c.colour])]));
  if (sig === signature) return false; signature = sig;
  for (const t of byType.keys()) delete Blockly.Blocks[t];
  byType.clear(); byKey.clear(); const defs: Record<string, unknown>[] = [];
  for (const pack of packs) {
    const cat = new Map(pack.categories.map((c) => [c.id, c]));
    for (const def of pack.customBlocks ?? []) {
      const c = cat.get(def.category); const r: Reg = { key: `${pack.id}.${def.id}`, type: typeFor(pack.id, def.id), pack, def, colour: def.colour ?? (c ? categoryColour(c) : 200) };
      byType.set(r.type, r); byKey.set(r.key, r); defs.push(blockJson(r));
      if(def.shape==='container'||(def.dynamic&&def.shape==='statement')){
        const root={...r,type:'definition_'+r.type};
        const json=blockJson(root);
        delete json.previousStatement;delete json.nextStatement;
        byType.set(root.type,root);defs.push(json);
      }
    }
  }
  if (packs.some(p=>p.id==='rust'))for(const def of rustTypeBlocks)if(!Blockly.Blocks[def.type])defs.push(def);
  if (defs.length) Blockly.defineBlocksWithJsonArray(defs);
  const scalar=Blockly.Blocks.graft_rust_scalar;
  if(scalar&&!scalar.graftValidator){
    const init=scalar.init;
    scalar.init=function(this:Blockly.Block){
      init.call(this);
      this.getField('TYPE')?.setValidator((value:string)=>/^[A-Za-z_]\w*(?:::[A-Za-z_]\w*)*$/.test(value)?value:null);
    };
    scalar.graftValidator=true;
  }
  return true;
}
