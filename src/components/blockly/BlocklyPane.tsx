import {arrangeStacks} from './arrangeStacks';
import {observeDrag} from './dragGuide';
import {BlockOverview} from './BlockOverview';
import {BlockPicker} from './BlockPicker';
import type {BlockChoice} from './blockSearch';
import {manageButton,useToolboxModules} from './ToolboxModules';
import type {ProgramCommands} from './programCommands';
import {languageWords} from '../../languages/highlight';
import { THEMES } from '../../themes';
import {legacyComment} from '../../languages/comments';
import {frameWorkspace,revealBlock,restoreCamera,saveCamera} from './viewport';
import {libraryItems,type LibraryIndex} from './library';
import {readVector,rustTypeItems,vectorInput} from '../../languages/modules/rust/typeBlocks';
import { argumentText, parseFieldArgs } from '../../languages/arguments';
import { sampleProgram } from '../../languages/samplePrograms';
import { walkStmts } from '../../types/ast';
import {ArrayEditor} from './ArrayEditor';
import {rowEditors} from './rowsField';
import { useCallback, useEffect, useRef, useState } from 'react';
import * as Blockly from 'blockly';
import type { CustomBlockDef, Expr, LanguageConfigJSON, Stmt } from '../../types';
import { ICONS, Icon, type IconName } from '../layout/Icons';
import { categoryColour, regByKey, regByType, registerPacks, slug, typeFor } from './customBlocks';

// Blockly normally lets an untyped value connect to any socket. Keep
// compile-time types and runtime expressions in separate connection domains.
export class TypeChecker extends Blockly.ConnectionChecker {
  override doTypeChecks(a:Blockly.Connection,b:Blockly.Connection){
    const typePort=(c:Blockly.Connection)=>!!c.getCheck()?.some(k=>k==='RustType'||k==='RustVec');
    return typePort(a)===typePort(b)&&super.doTypeChecks(a,b);
  }
}

const stmt = { previousStatement: null, nextStatement: null };
Blockly.defineBlocksWithJsonArray([
  {type:'program_entry',message0:'main()',nextStatement:null,style:'flow_blocks',tooltip:'Program entry point. Definitions live in separate stacks.'},
  { type: 'set_var', message0: 'set %1 to %2', args0: [{ type: 'field_input', name: 'NAME', text: 'x' }, { type: 'input_value', name: 'VALUE' }], style: 'var_blocks', tooltip: 'Store a value in a variable.', ...stmt },
  { type: 'push', message0: 'add %2 to list %1', args0: [{ type: 'field_input', name: 'NAME', text: 'nums' }, { type: 'input_value', name: 'VALUE' }], style: 'var_blocks', tooltip: 'Append a value to the end of a list.', ...stmt },
  { type: 'print', message0: 'print %1', args0: [{ type: 'input_value', name: 'VALUE' }], style: 'io_blocks', tooltip: 'Show a value in the console.', ...stmt },
  { type: 'flow_repeat', message0: 'repeat %1 times %2', args0: [{ type: 'input_value', name: 'TIMES' }, { type: 'input_statement', name: 'DO' }], style: 'flow_blocks', tooltip: 'Run the blocks inside again and again.', ...stmt },
  { type: 'flow_if', message0: 'if %1 then %2', args0: [{ type: 'input_value', name: 'COND' }, { type: 'input_statement', name: 'DO' }], style: 'flow_blocks', tooltip: 'Run the blocks inside only when the condition is true.', ...stmt },
  { type: 'change_var', message0: 'change %1 by %2', args0: [{ type: 'field_input', name: 'NAME', text: 'x' }, { type: 'input_value', name: 'VALUE' }], style: 'var_blocks', tooltip: 'Add a value to a variable (use a negative number to subtract).', ...stmt },
  { type: 'flow_while', message0: 'while %1 %2', args0: [{ type: 'input_value', name: 'COND' }, { type: 'input_statement', name: 'DO' }], style: 'flow_blocks', tooltip: 'Keep running the blocks inside while the condition is true.', ...stmt },
  { type: 'flow_ifelse', message0: 'if %1 then %2 else %3', args0: [{ type: 'input_value', name: 'COND' }, { type: 'input_statement', name: 'DO' }, { type: 'input_statement', name: 'ELSE' }], style: 'flow_blocks', tooltip: 'Run the first blocks if the condition is true, otherwise run the else blocks.', ...stmt },
  { type: 'flow_break', message0: 'break', args0: [], previousStatement: null, style: 'flow_blocks', tooltip: 'Leave the loop right away.' },
  { type: 'flow_continue', message0: 'continue', args0: [], previousStatement: null, style: 'flow_blocks', tooltip: 'Skip the rest of this round and start the next one.' },
  { type:'flow_iterate', message0:'for %1 in %2 %3',args0:[{type:'field_input',name:'NAME',text:'item'},{type:'input_value',name:'TO'},{type:'input_statement',name:'DO'}],style:'flow_blocks',...stmt },
  { type: 'flow_for', message0: 'for %1 from %2 to %3 %4', args0: [{ type: 'field_input', name: 'NAME', text: 'i' }, { type: 'input_value', name: 'FROM' }, { type: 'input_value', name: 'TO' }, { type: 'input_statement', name: 'DO' }], style: 'flow_blocks', tooltip: 'Count a variable up from the first number to just below the second.', ...stmt },
  { type: 'str', message0: '“%1”', args0: [{ type: 'field_input', name: 'TEXT', text: 'hello' }], output: 'String', style: 'math_blocks', tooltip: 'A piece of text.' },
  { type: 'not', message0: 'not %1', args0: [{ type: 'input_value', name: 'A' }], output: null, style: 'math_blocks', tooltip: 'Flips true to false and false to true.' },
  { type: 'len', message0: 'length of %1', args0: [{ type: 'input_value', name: 'A' }], output: 'Number', style: 'math_blocks', tooltip: 'How many items are in a list, or letters in a text.' },
  { type: 'idx', message0: 'item %2 of %1', inputsInline: true, args0: [{ type: 'input_value', name: 'A' }, { type: 'input_value', name: 'B' }], output: null, style: 'math_blocks', tooltip: 'The item at a position in a list. The first item is 0.' },
  { type: 'num', message0: '%1', args0: [{ type: 'field_number', name: 'V', value: 0 }], output: 'Number', style: 'math_blocks', tooltip: 'A number.' },
  { type: 'var_get', message0: '%1', args0: [{ type: 'field_input', name: 'N', text: 'x' }], output: null, style: 'var_blocks', tooltip: 'The value of a variable.' },
  { type: 'binop', message0: '%1 %2 %3', inputsInline: true, output: null, style: 'math_blocks', tooltip: 'Do maths or compare two values.',
    args0: [{ type: 'input_value', name: 'A' }, { type: 'field_dropdown', name: 'OP', options: ['+', '-', '*', '/', '%', '<', '>', '<=', '>=', '==', '!=', 'and', 'or'].map((o) => [o, o]) }, { type: 'input_value', name: 'B' }] },
  {type:'rust_function_def',message0:'%1 fn %2 ( %3 ) returns %4 %5',args0:[
    {type:'field_input',name:'VIS',text:'pub'},
    {type:'field_input',name:'NAME',text:'greet'},
    {type:'field_input',name:'PARAMS',text:''},
    {type:'field_input',name:'RESULT',text:''},
    {type:'input_statement',name:'DO'}],style:'flow_blocks',
    tooltip:'Rust visibility (blank for private), name, typed parameters and optional return type.'},
  {type:'cpp_namespace_function',message0:'namespace %1 define %2 parameters %3 %4',args0:[
    {type:'field_input',name:'SPACE',text:'tools'},
    {type:'field_input',name:'NAME',text:'value'},
    {type:'field_input',name:'PARAMS',text:''},
    {type:'input_statement',name:'DO'}],style:'flow_blocks',
    tooltip:'Define a C++ namespace function. Use tools::value to call value from outside tools.'},
  { type: 'function_def', message0: 'define function %1 parameters %2 %3', args0: [{ type: 'field_input', name: 'NAME', text: 'greet' }, { type: 'field_input', name: 'PARAMS', text: '' }, { type: 'input_statement', name: 'DO' }], style: 'flow_blocks', tooltip: 'Define a reusable function. Separate parameter names with commas.' },
  { type: 'function_call', message0: 'call function %1 with arguments %2', args0: [{ type: 'field_input', name: 'NAME', text: 'greet' }, { type: 'field_input', name: 'ARGS', text: '' }], style: 'flow_blocks', tooltip: 'Call a function. Enter comma-separated arguments.', ...stmt },
  { type: 'function_call_value', message0: 'result of %1 with arguments %2', args0: [{ type: 'field_input', name: 'NAME', text: 'add' }, { type: 'field_input', name: 'ARGS', text: '' }], output: null, style: 'math_blocks', tooltip: 'Call a function that returns a value.' },
  { type: 'function_return', message0: 'return %1', args0: [{ type: 'input_value', name: 'VALUE' }], style: 'flow_blocks', tooltip: 'Return a value from the current function.', ...stmt },
]);

const customParts = (b: Blockly.Block, def: CustomBlockDef) => {
  const fields: Record<string, string> = {}; const inputs: Record<string, Expr> = {};
  for (const a of def.args ?? []) { if(b.type===typeFor('rust','typed_vec')&&a.name==='vectorType')fields.vectorType=readVector(b.getInputTargetBlock(a.name));
    else if (a.kind === 'input') {
      const child=b.getInputTargetBlock(a.name);
      inputs[a.name]=child||!a.inputType?ex(child):
        a.inputType==='list'?{k:'var',n:String(a.default??'items')}:
        a.inputType==='str'?{k:'str',v:String(a.default??'')}:{k:'num',v:Number(a.default??0)};
    } else if (a.kind !== 'body') fields[a.name] = String(b.getFieldValue(a.name) ?? ''); }
  if(b.getField('KEYWORD')){
    const key=def.id==='wrap'?'head':'code';
    const visibility=b.getFieldValue('VISIBILITY');
    const keyword=b.getFieldValue('KEYWORD');
    const prefix=[visibility,keyword].filter(v=>v&&v!=='-').join(' ');
    if(prefix)fields[key]=prefix+(fields[key]?' '+fields[key]:'');
  }
  return { fields, inputs };
};
const ex = (b: Blockly.Block | null): Expr => {
  if (!b) return { k: 'num', v: 0 };
  if (b.type === 'num') return { k: 'num', v: Number(b.getFieldValue('V')) };
  if (b.type === 'var_get') return { k: 'var', n: String(b.getFieldValue('N')) };
  if (b.type === 'str') return { k: 'str', v: String(b.getFieldValue('TEXT')) };
  if (b.type === 'function_call_value') return { k: 'call', name: String(b.getFieldValue('NAME') || 'function'), args: parseFieldArgs(String(b.getFieldValue('ARGS') ?? '')) };
  const cr = regByType(b.type);
  if (cr) return { k: 'custom', block: cr.key, ...customParts(b, cr.def) };
  if (b.type === 'not') return { k: 'not', a: ex(b.getInputTargetBlock('A')) };
  if (b.type === 'len') return { k: 'len', a: ex(b.getInputTargetBlock('A')) };
  if (b.type === 'idx') return { k: 'idx', a: ex(b.getInputTargetBlock('A')), b: ex(b.getInputTargetBlock('B')) };
  return { k: 'bin', op: String(b.getFieldValue('OP')), a: ex(b.getInputTargetBlock('A')), b: ex(b.getInputTargetBlock('B')) };
};
const stmts = (first: Blockly.Block | null): Stmt[] => {
  const out: Stmt[] = [];
  for (let c = first; c; c = c.getNextBlock()) {
    if (!c.isEnabled()) continue; // "Disable block" in the context menu skips it
    const start=out.length;
    const id = c.id; const v = () => ex(c.getInputTargetBlock('VALUE')); const name = String(c.getFieldValue('NAME'));
    const body = () => stmts(c.getInputTargetBlock('DO'));
    switch (c.type) {
      case 'set_var': out.push({ id, kind: 'set', name, value: v() }); break;
      case 'push': out.push({ id, kind: 'push', name, value: v() }); break;
      case 'print': out.push({ id, kind: 'print', value: v() }); break;
      case 'flow_repeat': out.push({ id, kind: 'repeat', times: ex(c.getInputTargetBlock('TIMES')), body: body() }); break;
      case 'flow_if': out.push({ id, kind: 'if', cond: ex(c.getInputTargetBlock('COND')), body: body() }); break;
      case 'flow_ifelse': out.push({ id, kind: 'if', cond: ex(c.getInputTargetBlock('COND')), body: body(), orelse: stmts(c.getInputTargetBlock('ELSE')) }); break;
      case 'flow_while': out.push({ id, kind: 'while', cond: ex(c.getInputTargetBlock('COND')), body: body() }); break;
      case 'flow_iterate': out.push({id,kind:'for',iterable:true,name:String(c.getFieldValue('NAME')),from:{k:'num',v:0},to:ex(c.getInputTargetBlock('TO')),body:body()});break;
      case 'flow_for': out.push({ id, kind: 'for', name: String(c.getFieldValue('NAME')), from: ex(c.getInputTargetBlock('FROM')), to: ex(c.getInputTargetBlock('TO')), body: body() }); break;
      case 'change_var': out.push({ id, kind: 'change', name, value: v() }); break;
      case 'flow_break': out.push({ id, kind: 'break' }); break;
      case 'flow_continue': out.push({ id, kind: 'continue' }); break;
      case 'rust_function_def': {
        const parameters=String(c.getFieldValue('PARAMS')??'');
        const params=Array.from(parameters.matchAll(/(?:^|,)\s*(?:ref\s+)?(?:mut\s+)?(\w+)\s*:(?!:)/g),m=>m[1]);
        out.push({id,kind:'function',name:String(c.getFieldValue('NAME')),params,body:body(),
          rust:{parameters,visibility:String(c.getFieldValue('VIS')).trim(),result:String(c.getFieldValue('RESULT')).trim()}});
        break;
      }
      case 'cpp_namespace_function':
      case 'function_def': { const raw = String(c.getFieldValue('PARAMS') ?? ''); const params = raw.split(',').map((x) => x.trim()).filter(Boolean); out.push({ id, kind: 'function', name: String(c.getFieldValue('NAME') || 'function'), params, body: body() }); break; }
      case 'function_call': { const args = parseFieldArgs(String(c.getFieldValue('ARGS') ?? '')); out.push({ id, kind: 'invoke', name: String(c.getFieldValue('NAME') || 'function'), args }); break; }
      case 'function_return': out.push({ id, kind: 'return', value: c.getInputTargetBlock('VALUE') ? v() : undefined }); break;
      default: {
        const r = regByType(c.type); if (!r) break;
        const bodies: Record<string, Stmt[]> = {}; for (const a of r.def.args ?? []) if (a.kind === 'body') bodies[a.name] = stmts(c.getInputTargetBlock(a.name));
        out.push({ id, kind: 'custom', block: r.key, ...customParts(c, r.def), bodies });
      }
    }
    if(out.length>start){
      if(c.type.startsWith('definition_'))out[start].sourceScope='definition';
      else if(c.data==='graft:file')out[start].sourceScope='file';
    }
  }
  return out;
};
export const toProgram = (w: Blockly.Workspace): Stmt[] => {
  const program:Stmt[]=[];
  const groups=new Map<string,Extract<Stmt,{kind:'custom'}>>();
  for(const root of w.getTopBlocks(true)){
    const items=stmts(root);
    if(root.type!=='cpp_namespace_function'||!items.length){
      for(const item of items)program.push(item);
      continue;
    }
    // Rebuild the source declaration only. The Blockly roots have no links
    // to one another or to the execution stack.
    const space=String(root.getFieldValue('SPACE')??'').trim();
    const key=JSON.stringify([root.data,space]);
    let group=groups.get(key);
    if(!group){
      group={kind:'custom',id:'namespace:'+root.id,block:'cpp.namespace',
        fields:{space},inputs:{},bodies:{body:[]},sourceScope:'file'};
      groups.set(key,group);
      program.push(group);
    }
    group.bodies.body.push(...items);
  }
  return program.sort((a,b)=>Number(!!b.sourceScope||b.kind==='function')-Number(!!a.sourceScope||a.kind==='function'));
};

/** Only executable statements can join the entry stack. */
export const layout = (prog: Stmt[],hasMain=false) => {
  const namespaceMembers=new Map<Stmt,{space:string;group:string}>();
  const detached=new Set<Stmt>();
  for(const s of prog){
    if(s.kind!=='custom'||s.block!=='cpp.namespace'||!s.bodies.body?.length||
      !s.bodies.body.every(child=>child.kind==='function'))continue;
    detached.add(s);
    const group='graft:namespace:'+detached.size;
    for(const child of s.bodies.body)namespaceMembers.set(child,{space:s.fields.space,group});
  }
  const main=chainS(prog.filter(s=>!s.sourceScope&&!detached.has(s)));
  const left=hasMain?{type:'program_entry',deletable:false,...(main?{next:main}:{})}:main?.block;
  const roots:Record<string,unknown>[]=[];
  if(left)roots.push({...left,x:32,y:56});
  let y=56;
  walkStmts(prog,s=>{
    if(detached.has(s)||s.kind!=='function'&&!s.sourceScope)return;
    let block:Record<string,unknown>|undefined;
    if(s.kind==='function'){
      const body=chainS(s.body);
      const member=namespaceMembers.get(s);
      if(member)block={type:'cpp_namespace_function',id:s.id,data:member.group,
        fields:{SPACE:member.space,NAME:s.name,PARAMS:s.params.join(', ')},inputs:body?{DO:body}:{}};
      else block={type:s.rust?'rust_function_def':'function_def',id:s.id,fields:s.rust?
        {NAME:s.name,PARAMS:s.rust.parameters,VIS:s.rust.visibility,RESULT:s.rust.result}:{NAME:s.name,PARAMS:s.params.join(', ')},inputs:body?{DO:body}:{}};
    }else{
      block=chainS([s])?.block;
      if(!block)return;
      if(s.sourceScope==='definition'&&Blockly.Blocks['definition_'+block.type])block.type='definition_'+block.type;
      else block.data='graft:file';
    }
    roots.push({...block,x:left?500:32,y});
    const children=s.kind==='function'?s.body.length:s.kind==='custom'?Object.values(s.bodies).reduce((n,b)=>n+b.length,0):0;
    y+=130+children*56;
  });
  return {blocks:{languageVersion:0,blocks:roots}};
};

/** Workspaces saved before definitions were separate have them inside stacks; pull them out. */
const detach = (saved: object): object => {
  const copy = JSON.parse(JSON.stringify(saved)); const out: any[] = [];
  const clean = (b: any): any => {
    if (!b) return b;
    for (const i of Object.values<any>(b.inputs ?? {})) if (i.block) { const c = clean(i.block); if (c) i.block = c; else delete i.block; }
    const next = b.next ? clean(b.next.block) : undefined;
    if (next) b.next = { block: next }; else delete b.next;
    const reg=regByType(b.type);
    if(reg&&!b.inputs&&legacyComment(reg.key,b.fields?.code))return next;
    if (b.type !== 'function_def'&&b.type!=='rust_function_def') return b;
    delete b.next; out.push({ ...b, x: 460, y: 56 + out.length * 200 }); return next;
  };
  const tops = (copy.blocks?.blocks ?? []).map((b: any) => { const { x, y } = b; const c = clean(b); return c && { ...c, x, y }; }).filter(Boolean);
  if (copy.blocks) copy.blocks.blocks = [...tops, ...out];
  return copy;
};

type B = { block: Record<string, unknown> };
const eS = (e: Expr): B => {
  switch (e.k) {
    case 'num': return { block: { type: 'num', fields: { V: e.v } } };
    case 'str': return { block: { type: 'str', fields: { TEXT: e.v } } };
    case 'var': return { block: { type: 'var_get', fields: { N: e.n } } };
    case 'not': return { block: { type: 'not', inputs: { A: eS(e.a) } } };
    case 'len': return { block: { type: 'len', inputs: { A: eS(e.a) } } };
    case 'idx': return { block: { type: 'idx', inputs: { A: eS(e.a), B: eS(e.b) } } };
    case 'bin': return { block: { type: 'binop', fields: { OP: e.op }, inputs: { A: eS(e.a), B: eS(e.b) } } };
    case 'call': return { block: { type: 'function_call_value', fields: { NAME: e.name, ARGS: e.args.map(argumentText).join(', ') } } };
    case 'custom': {
      const r = regByKey(e.block); if (!r) return { block: { type: 'num', fields: { V: 0 } } };
      return { block: { type: r.type, ...customS(r.def, e.fields, e.inputs) } };
    }
  }
};
const customS = (def: CustomBlockDef, fields: Record<string, string>, inputs: Record<string, Expr>, bodies: Record<string, Stmt[]> = {}) => {
  const f: Record<string, unknown> = {}; const i: Record<string, unknown> = {};
  for (const a of def.args ?? []) {
    if(def===regByKey('rust.typed_vec')?.def&&a.name==='vectorType')i[a.name]=vectorInput(fields.vectorType);
    else if (a.kind === 'input') { if (inputs[a.name]) i[a.name] = eS(inputs[a.name]); }
    else if (a.kind === 'body') { const c = chainS(bodies[a.name] ?? []); if (c) i[a.name] = c; }
    else if (a.name in fields) f[a.name] = a.kind === 'number' ? Number(fields[a.name]) : fields[a.name];
  }
  return { fields: f, inputs: i };
};
const TYPES = { set: 'set_var', change: 'change_var', push: 'push', print: 'print', repeat: 'flow_repeat', for: 'flow_for', while: 'flow_while', if: 'flow_if', break: 'flow_break', continue: 'flow_continue' } as const;
/** Program -> Blockly serialization, used when code edits are applied back to blocks. */
const chainS = (ss: Stmt[]): B | undefined => ss.reduceRight<B | undefined>((next, s) => {
  if (s.kind === 'function') return next; // definitions are their own stacks (see layout)
  if (s.kind === 'invoke') { const cb: Record<string, unknown> = { type: 'function_call', fields: { NAME: s.name, ARGS: s.args.map(argumentText).join(', ') } }; if (next) cb.next = next; return { block: cb }; }
  if (s.kind === 'return') { const cb: Record<string, unknown> = { type: 'function_return', inputs: s.value ? { VALUE: eS(s.value) } : {} }; if (next) cb.next = next; return { block: cb }; }
  if (s.kind === 'custom') {
    const r = regByKey(s.block); if (!r) return next; // a block from a pack that is not loaded cannot be drawn
    const state=customS(r.def,s.fields,s.inputs,s.bodies);
    if(r.def.dynamic&&languageWords(r.pack.id).length){
      const key=r.def.id==='wrap'?'head':'code';
      let text=String(state.fields[key]??'');
      if(r.pack.id==='rust'){
        const vis=text.match(/^pub(?:\((?:crate|super|self)\))?(?= |$)/);
        if(vis){state.fields.VISIBILITY=vis[0];text=text.slice(vis[0].length+1);}
      }
      const word=text.split(' ',1)[0];
      if(languageWords(r.pack.id).includes(word)){
        state.fields.KEYWORD=word;
        text=text.slice(word.length+1);
      }
      state.fields[key]=text;
    }
    const cb: Record<string, unknown> = { type: r.type, ...state }; if (next) cb.next = next; return { block: cb };
  }
  const b: Record<string, unknown> = { type: TYPES[s.kind] };
  const body = (name: string, list: Stmt[]) => { const c = chainS(list); return c ? { [name]: c } : {}; };
  switch (s.kind) {
    case 'set': case 'push': case 'change': b.fields = { NAME: s.name }; b.inputs = { VALUE: eS(s.value) }; break;
    case 'print': b.inputs = { VALUE: eS(s.value) }; break;
    case 'repeat': b.inputs = { TIMES: eS(s.times), ...body('DO', s.body) }; break;
    case 'while': b.inputs = { COND: eS(s.cond), ...body('DO', s.body) }; break;
    case 'for':
      if(s.iterable){b.type='flow_iterate';b.fields={NAME:s.name};b.inputs={TO:eS(s.to),...body('DO',s.body)};break;}
      b.fields = { NAME: s.name }; b.inputs = { FROM: eS(s.from), TO: eS(s.to), ...body('DO', s.body) }; break;
    case 'break': case 'continue': break;
    case 'if': b.type = s.orelse?.length ? 'flow_ifelse' : 'flow_if'; b.inputs = { COND: eS(s.cond), ...body('DO', s.body), ...(s.orelse?.length ? body('ELSE', s.orelse) : {}) }; break;
  }
  if (next) b.next = next;
  return { block: b };
}, undefined);

/* ---- Toolbox: every block arrives pre-filled so it is complete the moment it is dragged out. ---- */
const sh = (type: string, fields: Record<string, unknown>, inputs?: Record<string, unknown>) => ({ shadow: { type, fields, ...(inputs ? { inputs } : {}) } });
const PRESETS: Record<string, Record<string, unknown>> = {
  set_var: { inputs: { VALUE: sh('num', { V: 0 }) } }, push: { inputs: { VALUE: sh('num', { V: 1 }) } }, print: { inputs: { VALUE: sh('num', { V: 0 }) } },
  flow_repeat: { inputs: { TIMES: sh('num', { V: 3 }) } },
  flow_if: { inputs: { COND: sh('binop', { OP: '<' }, { A: sh('var_get', { N: 'x' }), B: sh('num', { V: 10 }) }) } },
  binop: { inputs: { A: sh('num', { V: 1 }), B: sh('num', { V: 1 }) } },
  flow_ifelse: { inputs: { COND: sh('binop', { OP: '<' }, { A: sh('var_get', { N: 'x' }), B: sh('num', { V: 10 }) }) } },
  flow_while: { inputs: { COND: sh('binop', { OP: '<' }, { A: sh('var_get', { N: 'x' }), B: sh('num', { V: 10 }) }) } },
  flow_for: { inputs: { FROM: sh('num', { V: 0 }), TO: sh('num', { V: 5 }) } },
  change_var: { inputs: { VALUE: sh('num', { V: 1 }) } },
  not: { inputs: { A: sh('binop', { OP: '<' }, { A: sh('var_get', { N: 'x' }), B: sh('num', { V: 10 }) }) } },
  len: { inputs: { A: sh('var_get', { N: 'nums' }) } },
  idx: { inputs: { A: sh('var_get', { N: 'nums' }), B: sh('num', { V: 0 }) } },
};
const customItem = (l: LanguageConfigJSON, d: CustomBlockDef) => {
  const inputs: Record<string, unknown> = {};
  if(l.id==='rust'&&d.id==='typed_vec')inputs.vectorType=vectorInput();
  for (const a of d.args ?? []) if (a.kind === 'input') inputs[a.name] =
    a.inputType==='list'?sh('var_get',{N:a.default??'items'}):
    a.inputType==='str'||typeof a.default==='string'?sh('str',{TEXT:a.default??''}):
    sh('num',{V:Number(a.default??0)});
  return { kind: 'block', type: typeFor(l.id, d.id), ...(Object.keys(inputs).length ? { inputs } : {}) };
};
const media=import.meta.env.DEV?'/node_modules/blockly/media/':'/blockly-media/';
const blockItem = (l: LanguageConfigJSON, id: string) => { const d = l.customBlocks?.find((x) => x.id === id); return d ? customItem(l, d) : { kind: 'block', type: id, ...(PRESETS[id] ?? {}) }; };
const CAT_ICON: Record<string, IconName> = { flow: 'flow', vars: 'vars', math: 'math', io: 'console' };

/** Names currently used in the workspace, so variables can be dragged out of the toolbox instead of retyped. */
const usedNames = (w: Blockly.Workspace) => {
  const s = new Set<string>();
  for (const b of w.getAllBlocks(false)) { if (['set_var', 'change_var', 'flow_for', 'flow_iterate', 'push'].includes(b.type)) s.add(String(b.getFieldValue('NAME'))); if (b.type === 'var_get') s.add(String(b.getFieldValue('N'))); }
  return [...s].filter(Boolean).sort();
};
const varBlocks = (w: Blockly.Workspace, l: LanguageConfigJSON, ids: string[]) => {
  const names = usedNames(w); const out: unknown[] = [];
  for (const t of ids) {
    if (t === 'var_get') { if (!names.length) out.push(blockItem(l, t)); else for (const n of names) out.push({ kind: 'block', type: 'var_get', fields: { N: n } }); }
    else out.push(blockItem(l, t));
  }
  return out;
};
const essentials=[
  {id:'io',name:'Show a result',blocks:['print','str']},
  {id:'vars',name:'Variables',blocks:['set_var','change_var','var_get']},
  {id:'math',name:'Numbers',blocks:['num','binop']},
  {id:'flow',name:'Decisions & loops',blocks:['flow_if','flow_ifelse','flow_repeat']},
];
function starterToolbox(l:LanguageConfigJSON){
  const available=new Set(l.categories.flatMap(c=>c.blocks));
  const contents=essentials.flatMap(group=>{
    const category=l.categories.find(c=>c.id===group.id)??l.categories.find(c=>c.blocks.some(b=>group.blocks.includes(b)));
    const blocks=group.blocks.filter(id=>available.has(id));
    if(!category||!blocks.length)return [];
    return [{kind:'category',name:group.name,colour:categoryColour(category),
      cssConfig:{container:'blocklyToolboxCategory cat-'+slug(category.id),label:'blocklyTreeLabel blocklyToolboxCategoryLabel'},
      contents:blocks.map(id=>blockItem(l,id))}];
  });
  return contents.length?{kind:'categoryToolbox',contents}:undefined;
}
export const toolbox = (l: LanguageConfigJSON,simple=false) => (simple?starterToolbox(l):undefined)??({ kind: 'categoryToolbox', contents: [...l.categories.map((c) => ({
  kind: 'category', name: c.name, colour: categoryColour(c), cssConfig: { container: `blocklyToolboxCategory cat-${slug(c.id)}`, label: 'blocklyTreeLabel blocklyToolboxCategoryLabel' },
  ...(c.blocks.includes('var_get') ? { custom: `LIST_${c.id}` } : { contents: [...(c.id.startsWith('api_')?[manageButton]:[]), ...c.blocks.map((b) => blockItem(l, b)), ...(c.id === 'flow' ? [...(l.id==='python'?[{kind:'block',type:'flow_iterate'}]:[]),{ kind: 'block', type: 'function_def' },...(l.id==='rust'?[{kind:'block',type:'rust_function_def'}]:[]), { kind: 'block', type: 'function_call' }, { kind: 'block', type: 'function_return' }, { kind: 'block', type: 'function_call_value' }] : [])] }) })),
  ...(l.id==='rust'?[{kind:'category',name:'Types',colour:'#496984',contents:rustTypeItems}]:[]),
  ...(l.id==='cpp'?[{kind:'category',name:'Namespace functions',colour:'#496984',contents:[
    {kind:'block',type:'cpp_namespace_function'},
    {kind:'block',type:'function_call',fields:{NAME:'tools::value'}},
    {kind:'block',type:'function_call_value',fields:{NAME:'tools::value'}},
  ]}]:[]),
  {kind:'category',name:'Libraries',colour:'#55796B',custom:'PROJECT_LIBRARY'},
  ...(['java','csharp'].includes(l.id)?[]:[{kind:'category',name:l.id==='rust'?'Cached crates':'Packages',colour:'#55796B',custom:'LOCAL_PACKAGES'}])
] });
const blockTitles:Record<string,string>={
  print:'Print',set_var:'Set variable',change_var:'Change variable',var_get:'Read variable',
  binop:'Math or comparison',num:'Number',str:'Text',flow_repeat:'Repeat',flow_if:'If',
  flow_ifelse:'If / else',flow_for:'For loop',flow_while:'While loop',function_def:'Define function',
  function_call:'Call function',function_call_value:'Function result',function_return:'Return',
  push:'Add to list',len:'Length',idx:'Item at index'
};
const tips:Record<string,string>={
  print:'Show a value in Output. Try printing 42.',
  set_var:'Save a value under a name, such as score = 2.',
  change_var:'Add to an existing variable. Adding 1 to 2 gives 3.',
  var_get:'Read the current value of a variable.',
  flow_repeat:'Repeat the instructions inside a fixed number of times.',
  flow_if:'Run the body only when the condition is true.',
  flow_ifelse:'Choose one of two paths based on a condition.',
  flow_while:'Repeat while the condition is true. Change the condition to stop.',
  function_def:'Define a reusable action in its own stack.',
  function_call:'Run a named function with the arguments you supply.',
  function_call_value:'Use a function result as a value inside another block.',
  binop:'Combine two values using an operation such as 1 + 1.',
  num:'A number you can use in calculations.',str:'A piece of text, such as a greeting.'
};
export function blockCatalog(w:Blockly.WorkspaceSvg,l:LanguageConfigJSON,library?:LibraryIndex){
  const custom=new Map((l.customBlocks??[]).map(d=>[typeFor(l.id,d.id),d]));
  const items=new Map<string,BlockChoice>();
  type Category={name:string;custom?:string;contents?:unknown[]};
  for(const category of toolbox(l).contents as Category[]){
    const list=l.categories.find(c=>'LIST_'+c.id===category.custom);
    const rows=list?varBlocks(w,l,list.blocks):category.custom==='PROJECT_LIBRARY'?
      libraryItems(library,0,Number.MAX_SAFE_INTEGER):category.contents??[];
    for(const row of rows){
      const {kind,...state}=row as Blockly.serialization.blocks.State&{kind:string};
      if(kind!=='block'||!state.type||state.type==='program_entry')continue;
      const def=custom.get(state.type);
      const name=String(state.fields?.NAME??state.fields?.N??'');
      const id=JSON.stringify([state.type,state.fields??{},state.extraState??null,state.inputs??{}]);
      const base=def?.message??blockTitles[state.type]??state.type.replace(/_/g,' ');
      const title=name?base+' · '+name:base;
      const description=def?.tooltip??tips[state.type]??'';
      const keywords=[title,category.name,state.type.replace(/_/g,' '),description].join(' ').toLowerCase();
      const separate=!!def?.topLevel||['function_def','rust_function_def','cpp_namespace_function'].includes(state.type);
      items.set(id,{id,title,description,category:category.name,keywords,state,separate});
    }
  }
  return [...items.values()];
}
const registerLists = (w: Blockly.WorkspaceSvg, l: LanguageConfigJSON) => {
  for (const c of l.categories) if (c.blocks.includes('var_get')) w.registerToolboxCategoryCallback(`LIST_${c.id}`, (ws) => varBlocks(ws, l, c.blocks) as never);
};

const BS = (p: string, s: string, t: string) => ({ colourPrimary: p, colourSecondary: s, colourTertiary: t });
// Scratch-inspired palette: bright fills with a darker rim so stacked blocks read clearly.
const mkTheme = (dark: boolean, themeId = dark ? 'dark-plus' : 'light-plus', palette = THEMES.find(t=>t.id===themeId)!.swatch) => Blockly.Theme.defineTheme('graft-'+themeId, {
  name: 'graft-'+themeId, base: Blockly.Themes.Classic,
  blockStyles: { flow_blocks: BS('#445D86', '#617CA5', '#334968'), var_blocks: BS('#A34E32', '#C07858', '#85381E'),
    math_blocks: BS('#196E63', '#358679', '#10574F'), io_blocks: BS('#795280', '#976F9D', '#603E68') },
  fontStyle: { family: 'Inter, system-ui, sans-serif', weight: '600', size: 11 },
  componentStyles: { workspaceBackgroundColour: 'transparent', toolboxBackgroundColour: palette[0], toolboxForegroundColour: dark ? '#eef1fa' : '#1c2540',
    flyoutBackgroundColour: palette[0], flyoutForegroundColour: dark ? '#eef1fa' : '#1c2540', flyoutOpacity: 0.97, scrollbarColour: palette[1]+'66' },
});

/** Category icons are painted with CSS masks so they inherit the toolbox text colour in every theme. Packs may add categories, so this is rebuilt per language. */
const injectIconCss = (cats: { id: string }[]) => {
  let st = document.getElementById('blockly-cat-icons') as HTMLStyleElement | null;
  if (!st) { st = document.createElement('style'); st.id = 'blockly-cat-icons'; document.head.appendChild(st); }
  st.textContent = cats.map(({ id }) => {
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'><path d='${ICONS[CAT_ICON[id] ?? 'code']}'/></svg>`;
    const url = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
    return `.cat-${slug(id)} .blocklyToolboxCategoryLabel::before{content:'';display:inline-block;width:16px;height:16px;margin-right:6px;vertical-align:-3px;background:currentColor;-webkit-mask:${url} center/contain no-repeat;mask:${url} center/contain no-repeat}`;
  }).join('\n');
};

const sample = () => layout(sampleProgram());

const KEY = 'blocks-workspace';
const readSaved = (): object | null => { try { const t = localStorage.getItem(KEY); return t ? JSON.parse(t) : null; } catch { return null; } };
const writeSaved = (s: object) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage unavailable */ } };
const initialZoom = (compact:boolean) => compact ? Math.min(0.8, Math.max(0.55, (window.innerWidth - 100) / 410)) : 0.9;
const isCompact = () => window.matchMedia('(max-width: 720px), (pointer: coarse) and (max-width: 960px)').matches;

// Fit and pinch zoom can shrink the canvas to 30%. Keep the palette readable
// using Blockly's own layout scale so hit targets track the rendered blocks.
class ToolboxFlyout extends Blockly.VerticalFlyout {
  override getFlyoutScale(){
    return isCompact()?1:1.15;
  }
}

type Bin = { id: number; json: Blockly.serialization.blocks.State };
let binId = 0;
/** Renders the deleted blocks as real (read-only) blocks; tapping one restores it. */
function BinPreview({ items, themeId, dark, onPick }: { items: Bin[]; themeId?:string; dark: boolean; onPick: (it: Bin) => void }) {
  const el = useRef<HTMLDivElement>(null); const pick = useRef(onPick); pick.current = onPick;
  const map = useRef(new Map<string, Bin>()); const wsr = useRef<Blockly.WorkspaceSvg | null>(null);
  const [h, setH] = useState(120);
  useEffect(() => {
    const w = Blockly.inject(el.current!, { media, readOnly: true, renderer: 'zelos', theme: mkTheme(dark,themeId), sounds: false, zoom: { startScale: 0.8, controls: false, wheel: false, pinch: false },
      move: { scrollbars: { horizontal: true, vertical: true }, drag: true, wheel: true } });
    wsr.current = w; map.current.clear(); let y = 8;
    for (const it of items) {
      try { const b = Blockly.serialization.blocks.append({ ...it.json, x: 8, y }, w) as Blockly.BlockSvg; map.current.set(b.id, it); y += b.getHeightWidth().height + 14; } catch { /* unknown block type */ }
    }
    setH(Math.max(70, Math.min(y * 0.8 + 12, 300)));
    return () => { w.dispose(); wsr.current = null; };
  }, [items, dark, themeId]);
  useEffect(() => { if (wsr.current) Blockly.svgResize(wsr.current); }, [h]);
  // Blockly swallows pointer events on its own SVG before React sees them, so listen natively in the capture phase.
  useEffect(() => {
    const host = el.current!; let d: { x: number; y: number; t: Element | null } | null = null;
    const find = (t: Element | null) => { const id = t?.closest('[data-id]')?.getAttribute('data-id'); const root = id ? wsr.current?.getBlockById(id)?.getRootBlock() : null; return root ? map.current.get(root.id) ?? null : null; };
    const down = (e: PointerEvent) => { d = { x: e.clientX, y: e.clientY, t: e.target as Element }; };
    const up = (e: PointerEvent) => {
      if (!d) return; const moved = Math.hypot(e.clientX - d.x, e.clientY - d.y) > 8; const it = find(d.t); d = null;
      if (!moved && it) pick.current(it); // a drag is a scroll, not a tap
    };
    const cancel = () => { d = null; };
    host.addEventListener('pointerdown', down, true); host.addEventListener('pointerup', up, true); host.addEventListener('pointercancel', cancel, true);
    return () => { host.removeEventListener('pointerdown', down, true); host.removeEventListener('pointerup', up, true); host.removeEventListener('pointercancel', cancel, true); };
  }, []);
  return <div ref={el} className="bk-bin-view" style={{ height: h }} title="Tap a block to restore it" />;
}

interface Props { viewKey?:string; beginner?:boolean; blockScale?:number;onPickBlock?:(id:string)=>void; onClear?:()=>boolean; fileIndex?:number; commands?:ProgramCommands; focusRequest?:number; packages?:string[]; addPackage?:(name:string)=>void; library?:LibraryIndex; lang: LanguageConfigJSON; packs: LanguageConfigJSON[]; themeId?:string; dark: boolean; activeId?: string; load: { n: number; prog?: Stmt[] }; onProgram: (p: Stmt[]) => void }

export function BlocklyPane({ viewKey,beginner=false,blockScale=100,onPickBlock,onClear,fileIndex=0,commands,focusRequest,packages:allPackages,addPackage,library, lang:pack, packs, themeId, dark, activeId, load, onProgram }: Props) {
  const {visible:lang,available:packages,manage,dialog}=useToolboxModules(pack,allPackages);
  const [showAll,setShowAll]=useState(false);
  const simple=beginner&&!showAll;
  const host = useRef<HTMLDivElement>(null);
  const ws = useRef<Blockly.WorkspaceSvg | null>(null);
  const needsFrame=useRef(false);
  const pick=useRef(onPickBlock); pick.current=onPickBlock;
  const cb = useRef(onProgram); cb.current = onProgram;
  const local=useRef({packages,addPackage,offset:0});
  local.current={packages,addPackage,offset:local.current.packages===packages?local.current.offset:0};
  const showEntry=!!library?.entry.hasMain&&['c','cpp','rust','java','csharp'].includes(lang.id);
  const catalog=useRef(library);
  const page=useRef(0);
  if(catalog.current!==library){catalog.current=library;page.current=0;}
  const langRef = useRef(lang); langRef.current = lang;
  const packsRef = useRef(packs); packsRef.current = packs;
  const darkRef = useRef(dark); darkRef.current = dark;
  const dragTip=useRef<HTMLDivElement>(null);
  const selected = useRef<string | null>(null);
  const [compact, setCompact] = useState(isCompact);
  const [confirmClear, setConfirmClear] = useState(false);
  const [editing,setEditing] = useState<Blockly.Block|null>(null);
  const [bin, setBin] = useState<Bin[]>([]); const [binOpen, setBinOpen] = useState(false);

  useEffect(() => { const m = window.matchMedia('(max-width: 720px), (pointer: coarse) and (max-width: 960px)'); const f = () => setCompact(m.matches); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, []);

  // (Re)build the workspace when the layout class changes so phones get touch-sized controls; content survives via serialization.
  useEffect(() => {
    registerPacks(packsRef.current); injectIconCss(langRef.current.categories);
    const prev = ws.current ? Blockly.serialization.workspaces.save(ws.current) : null;
    const w = Blockly.inject(host.current!, { media, plugins:{connectionChecker:TypeChecker,flyoutsVerticalToolbox:ToolboxFlyout},toolbox: toolbox(langRef.current,simple), renderer: 'zelos', theme: mkTheme(darkRef.current,themeId), sounds: false,
      grid: { spacing: 24, length: 2, colour: 'rgba(128,128,128,.18)', snap: true },
      zoom: { controls: false, wheel: !compact, pinch: true, startScale: initialZoom(compact)*blockScale/100, minScale: 0.3, maxScale: 2, scaleSpeed: 1.2 },
      move: { scrollbars: true, drag: true, wheel: !compact }, trashcan: false });
    w.registerButtonCallback(manageButton.callbackKey,manage);
    const pageSize=25;
    w.registerToolboxCategoryCallback('LOCAL_PACKAGES',()=>{
      const {packages=[],offset}=local.current;
      const rows:Record<string,string>[]=[manageButton,{kind:'label',text:packages.length?'Add to this file':'No packages found'}];
      if(offset)rows.push({kind:'button',text:'Previous',callbackKey:'PKG_PREV'});
      packages.slice(offset,offset+pageSize).forEach((text,i)=>rows.push({kind:'button',text,callbackKey:'PKG_'+i}));
      if(offset+pageSize<packages.length)rows.push({kind:'button',text:'Next',callbackKey:'PKG_NEXT'});
      rows.push({kind:'label',text:'Search in Explorer > Add library'});
      return rows as never;
    });
    for(let i=0;i<pageSize;i++)w.registerButtonCallback('PKG_'+i,()=>{
      const {packages,offset,addPackage}=local.current;
      const name=packages?.[offset+i];
      if(name)addPackage?.(name);
    });
    w.registerButtonCallback('PKG_NEXT',()=>{local.current.offset+=pageSize;w.refreshToolboxSelection();});
    w.registerButtonCallback('PKG_PREV',()=>{local.current.offset=Math.max(0,local.current.offset-pageSize);w.refreshToolboxSelection();});
    w.registerToolboxCategoryCallback('PROJECT_LIBRARY',()=>[manageButton,...libraryItems(catalog.current,page.current)] as never);
    w.registerButtonCallback('LIBRARY_NEXT',()=>{page.current++;w.refreshToolboxSelection();});
    w.registerButtonCallback('LIBRARY_PREV',()=>{page.current=Math.max(0,page.current-1);w.refreshToolboxSelection();});
    ws.current = w; registerLists(w, langRef.current);
    const releaseDrag=observeDrag(w,dragTip.current!);
    rowEditors.set(w,setEditing);
    Blockly.Events.disable();
    const raw = prev ?? readSaved(); const saved = raw ? detach(raw) : null;
    try { Blockly.serialization.workspaces.load(saved ?? sample(), w); }
    catch { // never overwrite work we could not read (e.g. it uses a language pack that is gone): keep a copy and start from the sample
      if (saved && !prev) { try { localStorage.setItem(`${KEY}-unreadable`, JSON.stringify(saved)); } catch { /* storage unavailable */ } }
      w.clear(); Blockly.serialization.workspaces.load(sample(), w);
    }
    Blockly.Events.enable();
    cb.current(toProgram(w));
    let raf = 0; let timer = 0;
    w.addChangeListener((e: Blockly.Events.Abstract) => {
      if (e.type === Blockly.Events.BLOCK_DELETE) {
        const d = e as Blockly.Events.BlockDelete;
        if (d.recordUndo !== false && d.oldJson && !(d.oldJson as { shadow?: unknown }).shadow) setBin((b) => [{ id: ++binId, json: d.oldJson as Blockly.serialization.blocks.State }, ...b].slice(0, 30));
      }
      const u = e as unknown as { isUiEvent?: boolean; isUi?: boolean };
      if (e.type === Blockly.Events.SELECTED) {
        selected.current = (e as Blockly.Events.Selected).newElementId ?? null;
        let owner=selected.current?w.getBlockById(selected.current):null;
        // Value blocks share the statement's generated line.
        while(owner?.outputConnection&&owner.getParent())owner=owner.getParent();
        if(owner)pick.current?.(owner.type==='program_entry'?'graft:entry':owner.id);
      }
      if (u.isUiEvent ?? u.isUi) return;
      cancelAnimationFrame(raf); raf = requestAnimationFrame(() => cb.current(toProgram(w)));
      window.clearTimeout(timer); timer = window.setTimeout(() => writeSaved(Blockly.serialization.workspaces.save(w)), 400);
    });
    // Keeps Blockly sized through pane swaps, divider drags, tab switches and dock changes.
    const ro = new ResizeObserver(() => {
      Blockly.svgResize(w);
      if(needsFrame.current&&frameWorkspace(w))needsFrame.current=false;
    });
    ro.observe(host.current!);
    return () => { releaseDrag();cancelAnimationFrame(raf); window.clearTimeout(timer); writeSaved(Blockly.serialization.workspaces.save(w)); ro.disconnect(); commands?.suspend(); w.dispose(); if (ws.current === w) ws.current = null; };
  }, [compact]);

  useEffect(() => { const w = ws.current; if (!w) return; injectIconCss(lang.categories); registerLists(w, lang); w.updateToolbox(toolbox(lang,simple) as never); }, [lang,simple]);
  useEffect(()=>{
    const w=ws.current;
    if(!commands||!w)return;
    const detach=commands.bind(w,{encode:layout,decode:toProgram});
    const unsubscribe=commands.subscribe(event=>{
      if(event.type==='rejected')return;
      setConfirmClear(false);
      writeSaved(Blockly.serialization.workspaces.save(w));
      setBin([]);
      needsFrame.current=!frameWorkspace(w);
    });
    return ()=>{unsubscribe();detach();};
  },[commands,compact]);
  useEffect(()=>{commands?.changeLanguage(lang.id);},[commands,lang.id]);
  useEffect(()=>{ws.current?.refreshToolboxSelection();},[packages]);
  // Packs were added, removed or edited: re-register their blocks, then rebuild the workspace from the neutral program so every block matches its new definition.
  useEffect(() => {
    const w = ws.current; if (!w) return;
    const prog = toProgram(w); if (!registerPacks(packs)) return;
    commands?.resetHistory();
    commands?.enterFile(fileIndex,lang.id,undefined,showEntry);
    w.clearUndo();
    Blockly.Events.disable();
    try { w.clear(); Blockly.serialization.workspaces.load(layout(prog,showEntry), w); } finally { Blockly.Events.enable(); }
    registerLists(w, langRef.current); w.updateToolbox(toolbox(langRef.current,simple) as never);
    cb.current(toProgram(w)); writeSaved(Blockly.serialization.workspaces.save(w));
  }, [packs]);
  useEffect(() => { ws.current?.setTheme(mkTheme(dark,themeId)); }, [dark, themeId]);
  const cameraId=JSON.stringify([viewKey??fileIndex,lang.id,compact]);
  useEffect(()=>{
    const w=ws.current;
    if(!w)return;
    let timer=0,ready=false,frame=0;
    function restore(){
      if(!w||ws.current!==w||ready)return;
      const {viewWidth,viewHeight}=w.getMetrics();
      if(!viewWidth||!viewHeight)return;
      ready=true;
      if(restoreCamera(w,cameraId))needsFrame.current=false;
      const selectedBlock=selected.current?w.getBlockById(selected.current):null;
      if(selectedBlock)revealBlock(w,selectedBlock);
    }
    const observer=new ResizeObserver(()=>{if(!ready)restore();});
    observer.observe(host.current!);
    const save=()=>{if(ready&&ws.current===w)saveCamera(w,cameraId);};
    const changed=(e:Blockly.Events.Abstract)=>{
      if(e.type!==Blockly.Events.VIEWPORT_CHANGE||!ready)return;
      clearTimeout(timer);timer=window.setTimeout(save,250);
    };
    frame=requestAnimationFrame(restore);
    w.addChangeListener(changed);
    window.addEventListener('pagehide',save);
    return ()=>{
      observer.disconnect();cancelAnimationFrame(frame);clearTimeout(timer);
      window.removeEventListener('pagehide',save);
      if(ws.current===w){w.removeChangeListener(changed);save();}
    };
  },[cameraId]);
  const loaded=useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!ws.current) return;
    if(loaded.current===load.n){
      commands?.enterFile(fileIndex,lang.id,toProgram(ws.current),showEntry);
      return;
    }
    loaded.current=load.n;
    const resumed=commands?.enterFile(fileIndex,lang.id,load.prog,showEntry);
    if(load.n<1)return;
        const w = ws.current; Blockly.Events.disable(); // replacing the whole program is not "throwing blocks away"
    try { if(!resumed){ w.clear(); Blockly.serialization.workspaces.load(load.prog ? layout(load.prog,showEntry) : sample(), w); } } finally { Blockly.Events.enable(); }
    if(!resumed)w.clearUndo();
    needsFrame.current=true;
    cb.current(toProgram(w)); writeSaved(Blockly.serialization.workspaces.save(w)); setBin([]);
  }, [load.n,compact]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(()=>{
    const w=ws.current;
    if(!w)return;
    const frame=requestAnimationFrame(()=>{
      if(ws.current!==w)return;
      if(needsFrame.current){
        Blockly.svgResize(w);
        if(frameWorkspace(w))needsFrame.current=false;
      }
      const block=activeId==='graft:entry'?w.getTopBlocks(false).find(b=>b.type==='program_entry'):
        activeId?w.getBlockById(activeId):null;
      w.highlightBlock(block?.id??null);
      if(block)revealBlock(w,block);
    });
    return ()=>cancelAnimationFrame(frame);
  },[load.n,activeId,focusRequest,compact]);

  // Only rebuild on an entry mismatch, preserving edits made since the last load.
  useEffect(()=>{
    const w=ws.current;
    if(!w||w.getTopBlocks(false).some(b=>b.type==='program_entry')===showEntry)return;
    const prog=toProgram(w);
    Blockly.Events.disable();
    try{w.clear();Blockly.serialization.workspaces.load(layout(prog,showEntry),w);}
    finally{Blockly.Events.enable();}
    cb.current(toProgram(w));
    frameWorkspace(w);
  },[showEntry,compact]);
  useEffect(()=>{setConfirmClear(false);},[fileIndex,load.n,lang.id]);
  useEffect(() => { if (!confirmClear) return; const t = window.setTimeout(() => setConfirmClear(false), 3000); return () => window.clearTimeout(t); }, [confirmClear]);

  const zoom = useCallback((d: number) => { const w = ws.current; if (w) w.zoomCenter(d); }, []);
  const fit = useCallback(() => {
    const w=ws.current;
    if(!w)return;
    w.setScale(initialZoom(compact)*blockScale/100);
    w.scrollCenter();
  },[compact,blockScale]);
  const priorScale=useRef(blockScale);
  useEffect(()=>{
    if(priorScale.current!==blockScale)fit();
    priorScale.current=blockScale;
  },[blockScale,fit]);
  const del = () => { const b = selected.current ? ws.current?.getBlockById(selected.current) : null; if (b) { b.dispose(true); selected.current = null; } };
  const clear = () => { if (!confirmClear) { setConfirmClear(true); return; } const w = ws.current; if (w) {
      // The entry marker belongs to file metadata. Only its statements can
      // be restored individually from the bin. Undo restores the entire file.
      const tops = w.getTopBlocks(true).map(b=>b.type==='program_entry'?b.getNextBlock():b)
        .map(b=>b&&Blockly.serialization.blocks.save(b)).filter((j): j is Blockly.serialization.blocks.State => !!j);
      if(onClear){
        if(!onClear()){setConfirmClear(false);return;}
      }else{
        Blockly.Events.disable(); try { w.clear(); } finally { Blockly.Events.enable(); }
        w.clearUndo();
        cb.current(toProgram(w));
        writeSaved(Blockly.serialization.workspaces.save(w));
      }
      setBin([...tops.map((json) => ({ id: ++binId, json })).reverse(), ...bin].slice(0,30));
    }
    setConfirmClear(false); };
  const [overview,setOverview]=useState<{workspace:Blockly.WorkspaceSvg;selected:string|null;file:number}|null>(null);
  const [picker,showPicker]=useState<{workspace:Blockly.WorkspaceSvg;anchor:string|null;initial:string;items:BlockChoice[];file:number;pack:LanguageConfigJSON}|null>(null);
  const openPicker=(initial='')=>{
    const workspace=ws.current;
    if(!workspace||document.querySelector('dialog[open]'))return;
    const anchor=selected.current;
    workspace.getToolbox()?.clearSelection();
    showPicker({workspace,anchor,initial,items:blockCatalog(workspace,lang,library),file:fileIndex,pack:lang});
  };
  const [announcement,announce]=useState('');
  const fieldCursor=useRef({block:'',index:-1});
  const hold=useRef<{timer:number;x:number;y:number} | null>(null);
  const releaseHold=()=>{if(hold.current)clearTimeout(hold.current.timer);hold.current=null;};
  useEffect(()=>releaseHold,[fileIndex,compact]);
  function blockKey(event:React.KeyboardEvent<HTMLDivElement>){
    const w=ws.current;
    if(!w||event.target!==host.current||event.altKey||event.metaKey||event.ctrlKey)return;
    const key=event.key;
    if(!['ArrowDown','ArrowUp','ArrowLeft','ArrowRight','Enter','Delete','Home','End'].includes(key))return;
    event.preventDefault();event.stopPropagation();
    const blocks=w.getAllBlocks(true).filter(b=>!b.isShadow());
    if(!blocks.length){announce('Empty workspace. Press slash to insert a block.');return;}
    const index=blocks.findIndex(b=>b.id===selected.current);
    if(key==='Delete'){
      if(index>=0&&blocks[index].isDeletable()){del();announce('Deleted block. Use Undo to restore.');}
      return;
    }
    const i=key==='End'?blocks.length-1:key==='Home'?0:Math.max(0,Math.min(blocks.length-1,
      index+(key==='ArrowDown'?1:key==='ArrowUp'?-1:0)));
    const block=blocks[i];
    if(index!==i){block.select();selected.current=block.id;revealBlock(w,block);}
    const fields=block.inputList.flatMap(input=>input.fieldRow).filter(f=>f.isCurrentlyEditable());
    const description='Block '+(i+1)+' of '+blocks.length+'. '+block.toString(120);
    if(!fields.length||!['Enter','ArrowLeft','ArrowRight'].includes(key)){
      fieldCursor.current={block:block.id,index:-1};
      announce(description+'. '+fields.length+' editable fields.');return;
    }
    const old=fieldCursor.current.block===block.id?fieldCursor.current.index:-1;
    const next=key==='Enter'?Math.max(0,old):key==='ArrowRight'?(old+1)%fields.length:old<=0?fields.length-1:old-1;
    fieldCursor.current={block:block.id,index:next};
    announce(description+'. Field '+(next+1)+' of '+fields.length+'. '+fields[next].getText());
    if(key==='Enter')fields[next].showEditor();
  }
  const restore = (it: Bin) => {
    const w = ws.current; if (!w) return;
    const v = w.getMetricsManager().getViewMetrics(true); const j = { ...it.json, x: v.left + 40, y: v.top + 40 };
    try { (Blockly.serialization.blocks.append(j, w) as Blockly.BlockSvg).select(); } catch { /* block type no longer available */ }
    setBin((all) => all.filter((x) => x.id !== it.id)); if (bin.length <= 1) setBinOpen(false);
  };

  const Btn = ({ icon, label, onClick, cls = '' }: { icon: IconName; label: string; onClick: () => void; cls?: string }) =>
    <button className={cls} title={label} aria-label={label} onClick={onClick}><Icon d={ICONS[icon]} size={18} /></button>;

  return (
    <div className="blockly-wrap" onKeyDown={event=>{
      if(event.defaultPrevented||event.nativeEvent.isComposing||event.ctrlKey||event.metaKey||event.altKey||
        !(event.target instanceof Element)||!event.target.closest('.blockly-host')||
        event.target.closest('input,textarea,button,select,[contenteditable=true],.blocklyToolboxDiv,.blocklyFlyout')||
        document.querySelector('dialog[open],.graft-menu-open'))return;
      if(event.key==='/'||/^[a-zA-Z]$/.test(event.key)){
        event.preventDefault();event.stopPropagation();openPicker(event.key==='/'?'':event.key);
      }
    }}>
      {overview&&overview.file===fileIndex&&overview.workspace===ws.current&&
        <BlockOverview workspace={overview.workspace} selected={overview.selected} close={()=>setOverview(null)}/>}
      {picker&&picker.file===fileIndex&&picker.pack===lang&&picker.workspace===ws.current&&
        <BlockPicker workspace={picker.workspace} anchor={picker.anchor} initial={picker.initial}
          items={picker.items} language={lang.id} close={()=>showPicker(null)}/>}
      {/* Transparent edges keep the full Blockly drag target available. */}
      <svg className="scroll-paints" width="0" height="0" aria-hidden="true">
        <defs>
          {['vertical','horizontal'].map(axis=>
            <linearGradient key={axis} id={'graft-scroll-'+axis} x2={axis==='vertical'?'100%':'0%'} y2={axis==='horizontal'?'100%':'0%'}>
              <stop offset="24%" stopColor="transparent"/>
              <stop offset="25%" stopColor="var(--scroll-ink)"/>
              <stop offset="75%" stopColor="var(--scroll-ink)"/>
              <stop offset="76%" stopColor="transparent"/>
            </linearGradient>)}
        </defs>
      </svg>
      <div ref={host} className="blockly-host" tabIndex={0} role="group"
        aria-label="Block editor. Up and down select blocks. Left and right select fields. Enter edits. Slash inserts. Delete removes."
        onKeyDownCapture={blockKey}
        onPointerDownCapture={e=>{
          releaseHold();
          if(e.pointerType!=='touch'||!e.isPrimary||!(e.target instanceof Element)||!e.target.closest('.blocklyMainBackground'))return;
          hold.current={x:e.clientX,y:e.clientY,timer:window.setTimeout(()=>{
            hold.current=null;
            if(!ws.current||ws.current.isDragging())return;
            Blockly.hideChaff();openPicker();
          },650)};
        }}
        onPointerMoveCapture={e=>{if(hold.current&&Math.hypot(hold.current.x-e.clientX,hold.current.y-e.clientY)>9)releaseHold();}}
        onPointerUpCapture={releaseHold} onPointerCancelCapture={releaseHold}/>
      <span role="status" style={{position:'absolute',width:1,height:1,overflow:'hidden',clipPath:'inset(50%)'}}>{announcement}</span>
      <div ref={dragTip} className="drag-guidance" role="status" aria-live="polite" hidden/>
      {editing && <ArrayEditor block={editing} close={()=>setEditing(null)}
        current={()=>ws.current?.getBlockById(editing.id)===editing}/>}
      {dialog}
      <div className="bk-tools" role="toolbar" aria-label="Block editor tools">
        <Btn icon="projects" label="Workspace map and block details" onClick={()=>{
          if(ws.current)setOverview({workspace:ws.current,selected:selected.current,file:fileIndex});
        }}/>
        <Btn icon="findProject" label="Search and insert blocks"  onClick={()=>openPicker()}/>
        {beginner&&<button className="toolbox-level" aria-pressed={showAll} title="Switch between starter and full toolbox" onClick={()=>setShowAll(v=>!v)}>{simple?'All blocks':'Basics'}</button>}
        <Btn icon="undo" label="Undo" onClick={() => ws.current?.undo(false)} />
        <Btn icon="redo" label="Redo" onClick={() => ws.current?.undo(true)} />
        <i className="sep" />
        <Btn icon="zoomOut" label="Zoom out" onClick={() => zoom(-1)} />
        <Btn icon="zoomIn" label="Zoom in" onClick={() => zoom(1)} />
        <Btn icon="fit" label="Fit all blocks" onClick={() => ws.current?.zoomToFit()} />
        <Btn icon="reset" label="Reset zoom and center blocks" onClick={fit} />
        <Btn icon="broom" label="Tidy up blocks" onClick={() => {
          const w=ws.current;
          if(w&&arrangeStacks(w))frameWorkspace(w);
        }} />
        <i className="sep" />
        <Btn icon="close" label="Delete selected block" onClick={del} />
        <button className={binOpen ? 'on' : ''} title="Deleted blocks" aria-label={`Deleted blocks (${bin.length})`} aria-expanded={binOpen} onClick={() => setBinOpen((o) => !o)}>
          <Icon d={ICONS.trash} size={18} />{bin.length > 0 && <b className="badge-n">{bin.length}</b>}</button>
        <button className={confirmClear ? 'danger' : ''} title="Clear all blocks" aria-label={confirmClear ? 'Tap again to clear all blocks' : 'Clear all blocks'} onClick={clear}>
          <Icon d={ICONS.trashAll} size={18} />{confirmClear && <span>Tap again</span>}</button>
      </div>
      {binOpen && <>
        <div className="bk-backdrop" onClick={() => setBinOpen(false)} />
        <div className="bk-bin" role="dialog" aria-label="Deleted blocks">
          <div className="bk-bin-head"><b>Deleted blocks</b><span className="spacer" />
            {bin.length > 0 && <button onClick={() => { setBin([]); setBinOpen(false); }}>Empty</button>}
            <button aria-label="Close" onClick={() => setBinOpen(false)}><Icon d={ICONS.close} size={14} /></button></div>
          {bin.length ? <><BinPreview items={bin} themeId={themeId} dark={dark} onPick={restore} /><div className="empty">Tap a block to put it back.</div></>
            : <div className="empty">Nothing here. Blocks you delete show up so you can bring them back.</div>}
        </div></>}
    </div>
  );
}
