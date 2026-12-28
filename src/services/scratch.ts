import type { Expr, Stmt } from '../types';
import { projectZip } from './archive';

type Input = [number, string | (number | string)[], (number | string)[]?];
type Block = {
  opcode: string; parent: string | null; next: string | null;
  fields: Record<string, [string,string]>; inputs: Record<string, Input>;
  shadow: boolean; topLevel: boolean; x?: number; y?: number;
};
const backdrop = '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360"><rect width="480" height="360" fill="#f4f6fb"/></svg>';
const assetId = 'c5d60e7abecff3b047a8b669ad8d88d9';
export const operators = new Map([
  ['+', 'add'], ['-', 'subtract'], ['*', 'multiply'], ['/', 'divide'], ['%', 'mod'],
  ['<', 'lt'], ['>', 'gt'], ['==', 'equals'], ['and', 'and'], ['or', 'or'],
]);
const comparisons = new Set(['<','>','==','!=','>=','<=','and','or']);
export const booleanOp = (op: string) => comparisons.has(op);
const inverted = new Map([['!=','=='],['>=','<'],['<=','>']]);
const text = (s: string): Input => [1, [10, s]];

export function scratchProject(program: Stmt[]) {
  if (!program.length) throw Error('Select a nonempty block program.');
  const blocks: Record<string, Block> = {};
  const variables: Record<string, [string,number]> = {};
  const names = new Map<string, string>();
  const warnings = new Set<string>();
  let counter = 0;
  function variable(name: string): [string,string] {
    let id = names.get(name);
    if (!id) { id = 'v' + names.size; names.set(name, id); variables[id] = [name, 0]; }
    return [name, id];
  }
  function block(opcode: string, parent: string | null) {
    const id = 'b' + ++counter;
    blocks[id] = { opcode, parent, next: null, fields: {}, inputs: {}, shadow: false, topLevel: !parent };
    return id;
  }
  function expr(e: Expr, parent: string, condition = false): Input {
    const bool = e.k === 'not' || (e.k === 'bin' && booleanOp(e.op));
    if (condition !== bool) throw Error('Scratch requires comparisons in conditions and numbers or text in value inputs.');
    if (e.k === 'num' && Number.isFinite(e.v)) return [1,[4,String(e.v)]];
    if (e.k === 'str') return text(e.v);
    if (e.k === 'var') return [3,[12,...variable(e.n)],[10,'']];
    if (e.k === 'not' || (e.k === 'bin' && inverted.has(e.op))) {
      const id = block('operator_not',parent);
      blocks[id].inputs.OPERAND = expr(e.k === 'not' ? e.a : {...e, op: inverted.get(e.op)!}, id, true);
      return [2,id];
    }
    if (e.k === 'bin') {
      const op = operators.get(e.op);
      if (!op) throw Error('Unsupported Scratch operator ' + e.op);
      const logic = e.op === 'and' || e.op === 'or';
      if (!logic) warnings.add('Scratch coerces text and numbers. Division, modulo and comparisons can differ from source.');
      if (e.op === '+' && (e.a.k === 'str' || e.b.k === 'str')) throw Error('Use numeric addition. Scratch text joining needs a separate block.');
      const id = block('operator_' + op, parent);
      const key = bool ? 'OPERAND' : 'NUM';
      blocks[id].inputs[key+'1'] = expr(e.a,id,logic);
      blocks[id].inputs[key+'2'] = expr(e.b,id,logic);
      return bool ? [2,id] : [3,id,[4,'']];
    }
    throw Error('Unsupported Scratch expression ' + e.k);
  }
  function stack(ss: Stmt[], parent: string): string | undefined {
    let first: string | undefined, prev = parent;
    for (const s of ss) {
      if (s.kind==='for') {
        if (s.from.k!=='num' || s.to.k!=='num' || !Number.isSafeInteger(s.from.v) || !Number.isSafeInteger(s.to.v))
          throw Error('Scratch range export requires integer literal bounds.');
        const count=s.to.v-s.from.v;
        if (count<=0) continue;
        if (!Number.isSafeInteger(count) || !Number.isSafeInteger(s.from.v-1)) throw Error('Range exceeds safe integer precision.');
        const writes=(body:Stmt[]):boolean=>body.some(x=>
          ('name' in x && x.name===s.name) || ('body' in x && writes(x.body)) || (x.kind==='if' && !!x.orelse && writes(x.orelse)));
        if (writes(s.body)) throw Error('Scratch range export requires an unmodified loop counter.');
        const start=stack([{id:s.id,kind:'set',name:s.name,value:{k:'num',v:s.from.v-1}},
          {id:s.id,kind:'repeat',times:{k:'num',v:count},body:[{id:s.id,kind:'change',name:s.name,value:{k:'num',v:1}},...s.body]}],prev)!;
        if (first) blocks[prev].next=start; else first=start;
        prev=blocks[start].next!;
        continue;
      }
      const opcode = s.kind === 'set' ? 'data_setvariableto' : s.kind === 'change' ? 'data_changevariableby'
        : s.kind === 'print' ? 'data_addtolist' : s.kind === 'repeat' ? 'control_repeat'
        : s.kind === 'while' ? 'control_repeat_until' : s.kind === 'if' ? (s.orelse?.length ? 'control_if_else' : 'control_if') : '';
      if (!opcode) throw Error('Unsupported Scratch block ' + (s.kind === 'custom' ? s.block : s.kind) + ' (' + s.id + ')');
      const id = block(opcode,prev), b = blocks[id];
      if (first) blocks[prev].next = id; else first = id;
      prev = id;
      if (s.kind === 'set' || s.kind === 'change') {
        b.fields.VARIABLE = variable(s.name); b.inputs.VALUE = expr(s.value,id);
        if (s.kind === 'change') warnings.add('Change blocks assume numeric variables.');
      } else if (s.kind === 'print') {
        b.fields.LIST = ['Output','output']; b.inputs.ITEM = expr(s.value,id);
      } else if (s.kind === 'if' || s.kind === 'repeat' || s.kind === 'while') {
        if (s.kind === 'repeat') {
          b.inputs.TIMES = expr(s.times,id);
          warnings.add('Scratch rounds repeat counts. Use whole numbers.');
        } else b.inputs.CONDITION = expr(s.kind === 'while' ? {k:'not',a:s.cond} : s.cond,id,true);
        const body = stack(s.body,id);
        if (body) b.inputs.SUBSTACK = [2, body];
        const other = s.kind === 'if' && s.orelse && stack(s.orelse,id);
        if (other) b.inputs.SUBSTACK2 = [2,other];
      }
    }
    return first;
  }
  const hat = block('event_whenflagclicked',null);
  Object.assign(blocks[hat], {x:48,y:48});
  const clear = block('data_deletealloflist',hat);
  blocks[hat].next = clear;
  blocks[clear].fields.LIST = ['Output','output'];
  blocks[clear].next = stack(program,clear) ?? null;
  const project = {
    targets: [{isStage:true,name:'Stage',variables, lists:{output:['Output',[]]}, broadcasts:{},blocks,comments:{},
      currentCostume:0,costumes:[{name:'Paper',assetId,dataFormat:'svg',md5ext:assetId+'.svg',rotationCenterX:240,rotationCenterY:180,bitmapResolution:1}],
      sounds:[],volume:100,layerOrder:0,tempo:60,videoTransparency:50,videoState:'off',textToSpeechLanguage:null}],
    monitors:[{id:'output',mode:'list',opcode:'data_listcontents',params:{LIST:'Output'},spriteName:null,value:[],width:420,height:300,x:30,y:30,visible:true}],
    extensions:[],meta:{semver:'3.0.0',vm:'3.0.0',agent:'Graft'}
  };
  return {project, warnings:[...warnings]};
}

export function scratchZip(project: ReturnType<typeof scratchProject>['project']) {
  return projectZip([['project.json',JSON.stringify(project)],[assetId+'.svg',backdrop]]);
}
