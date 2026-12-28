import { projectZip,validPath,zipChecksum } from './archive';
import type { Expr, Stmt } from '../types';
import { booleanOp, operators, type scratchProject } from './scratch';

export type Project = ReturnType<typeof scratchProject>['project'];
const limit = 8 * 1024 * 1024;

// Assets are never evaluated or written to disk. Inflate only when exporting a copy.
export async function openScratch(file:Blob) {
  if (file.size > 128 * 1024 * 1024) throw Error('Scratch archive exceeds 128 MiB.');
  const tail = new DataView(await file.slice(Math.max(0,file.size-65557)).arrayBuffer());
  let end = tail.byteLength - 22;
  while (end >= 0 && tail.getUint32(end,true) !== 0x06054b50) end--;
  if (end < 0) throw Error('Invalid Scratch ZIP.');
  const offset = tail.getUint32(end+16,true), size = tail.getUint32(end+12,true);
  if (size > limit) throw Error('Archive directory too large.');
  const dir = new DataView(await file.slice(offset,offset+size).arrayBuffer());
  const entries=new Map<string,()=>Promise<Uint8Array<ArrayBuffer>>>();
  let total=0;
  for (let i=0; i<size;) {
    if (dir.getUint32(i,true) !== 0x02014b50) throw Error('Invalid ZIP entry.');
    const nameSize = dir.getUint16(i+28,true);
    const name = new TextDecoder().decode(new Uint8Array(dir.buffer,i+46,nameSize));
    if (!validPath(name)||entries.has(name)||entries.size>=4096) throw Error('Invalid Scratch archive entries.');
    total+=dir.getUint32(i+24,true);
    if (total>128*1024*1024) throw Error('Expanded project exceeds 128 MiB.');
    const position=i;
    entries.set(name,async()=>{
      const i=position;
      const limit=name==='project.json'?8*1024*1024:64*1024*1024;
      const start = dir.getUint32(i+42,true), compressed = dir.getUint32(i+20,true);
      const method = dir.getUint16(i+10,true), length = dir.getUint32(i+24,true);
      if (length > limit || compressed > limit || ![0,8].includes(method)) throw Error('Unsupported project compression or size.');
      const h = new DataView(await file.slice(start,start+30).arrayBuffer());
      if (h.getUint32(0,true) !== 0x04034b50) throw Error('Invalid ZIP header.');
      const data = start+30+h.getUint16(26,true)+h.getUint16(28,true);
      const stream = file.slice(data,data+compressed).stream();
      const reader = (method ? stream.pipeThrough(new DecompressionStream('deflate-raw')) : stream).getReader();
      const bytes = new Uint8Array(length);
      let written = 0;
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        if (written+chunk.value.length > length) { await reader.cancel(); throw Error('Invalid project size.'); }
        bytes.set(chunk.value,written); written += chunk.value.length;
      }
      if (zipChecksum(bytes)!==dir.getUint32(i+16,true)) throw Error('Scratch project checksum mismatch.');
      if (written !== length) throw Error('Incomplete Scratch project.');
      return bytes;
    });
    i += 46 + nameSize + dir.getUint16(i+30,true) + dir.getUint16(i+32,true);
  }
  const read=entries.get('project.json');
  if (!read) throw Error('Missing project.json.');
  const project:Project=JSON.parse(new TextDecoder('utf8',{fatal:true}).decode(await read()));
  if (!Array.isArray(project.targets) || !project.targets.some(t=>t.isStage)) throw Error('Missing Scratch stage.');
  const scripts=events(project);
  return {
    project,
    scripts,
    async append(addition:Project) {
      const merged=appendStage(project,addition);
      const files:[string,string|Uint8Array<ArrayBuffer>][]=[['project.json',JSON.stringify(merged)]];
      for (const [name,load] of entries) if(name!=='project.json') files.push([name,await load()]);
      return projectZip(files);
    }
  };
}

// Give every generated ID its own namespace so existing blocks, variables and monitors survive.
function appendStage(original:Project,addition:Project) {
  const copy=structuredClone(original);
  const stage=copy.targets.find(t=>t.isStage)!;
  const generated=structuredClone(addition.targets[0]);
  const prefix='graft_'+crypto.randomUUID()+'_';
  const used=new Set<string>();
  for(const target of copy.targets) {
    for(const item of Object.values(target.variables)) used.add(item[0]);
    for(const item of Object.values(target.lists)) used.add(String(item[0]));
  }
  const label=(name:string,separator=' ')=>{
    let candidate=name;
    for(let i=2;used.has(candidate);i++) candidate=name+separator+i;
    used.add(candidate);
    return candidate;
  };
  const names=new Map<string,string>();
  for(const [id,[name,value]] of Object.entries(generated.variables)) {
    const next=label(name,'_');
    names.set(id,next);
    stage.variables[prefix+id]=[next,value];
  }
  const output=label('Output');
  names.set('output',output);
  const lists:Record<string,[string,unknown[]]>=stage.lists as unknown as Record<string,[string,unknown[]]>;
  lists[prefix+'output']=[output,[]];
  let x=48;
  for(const b of Object.values(stage.blocks)) if(b.topLevel) x=Math.max(x,(b.x??0)+400);
  for(const [id,b] of Object.entries(generated.blocks)) {
    if(b.topLevel) b.x=x;
    if(b.parent) b.parent=prefix+b.parent;
    if(b.next) b.next=prefix+b.next;
    for(const field of Object.values(b.fields)) {
      field[0]=names.get(field[1])??field[0];
      field[1]=prefix+field[1];
    }
    for(const input of Object.values(b.inputs)) {
      const v=input[1];
      if(typeof v==='string') input[1]=prefix+v;
      else if(v[0]===12) {
        v[1]=names.get(String(v[2]))??v[1];
        v[2]=prefix+v[2];
      }
    }
    stage.blocks[prefix+id]=b;
  }
  const monitor=structuredClone(addition.monitors[0]);
  monitor.id=prefix+'output'; monitor.params.LIST=output;
  monitor.x=10;monitor.y=10;monitor.width=190;monitor.height=120;
  (copy.monitors??=[]).push(monitor);
  return copy;
}

const eventLabels=new Map([
  ['event_whenflagclicked','Green flag'],['event_whenkeypressed','Key pressed'],
  ['event_whenthisspriteclicked','Sprite clicked'],['event_whenstageclicked','Stage clicked'],
  ['event_whenbroadcastreceived','Broadcast received'],['control_start_as_clone','Clone created'],
  ['event_whenbackdropswitchesto','Backdrop changed'],
]);
function events(project:Project) {
  return project.targets.flatMap(t=>Object.values(t.blocks).filter(b=>eventLabels.has(b.opcode)).map(hat=>({
    label:t.name+' / '+eventLabels.get(hat.opcode)+' '+Object.values(hat.fields??{}).map(f=>f[0]).join(' '),
    hat,blocks:t.blocks
  })));
}

export async function readScratch(file:Blob) {
  return scratchProgram((await openScratch(file)).project);
}
const reverse = new Map([...operators].map(([symbol,name]) => ['operator_'+name,symbol]));
export function scratchProgram(project:Project,selection?:number):Stmt[] {
  const scripts=events(project);
  const flags=scripts.filter(s=>s.hat.opcode==='event_whenflagclicked');
  const selected=selection===undefined?(flags.length===1?flags[0]:undefined):scripts[selection];
  if (!selected) throw Error('Choose one event script to extract in the Scratch panel.');
  const {hat,blocks} = selected;
  const isOutput=(id:string)=>id==='output'||/^graft_[a-f0-9-]+_output$/.test(id);
  const visited = new Set<string>();
  const get = (id: string, depth: number) => {
    if (depth > 100 || visited.size >= 20000 || visited.has(id) || !Object.prototype.hasOwnProperty.call(blocks,id)) throw Error('Invalid, cyclic or oversized Scratch script.');
    visited.add(id);
    return blocks[id];
  };
  function identifier(value: unknown) {
    if (typeof value !== 'string' || !/^[A-Za-z_]\w*$/.test(value)) throw Error('Use simple variable identifiers in Scratch before importing.');
    return value;
  }
  type Block = typeof hat;
  function value(b: Block, key: string, depth: number): Expr {
    const v = b.inputs[key]?.[1];
    if (Array.isArray(v)) {
      if (v[0] === 12) return {k:'var',n:identifier(v[1])};
      if (v[0] === 10 && typeof v[1] === 'string') return {k:'str',v:v[1]};
      if ([4,5,6,7,8].includes(Number(v[0])) && Number.isFinite(Number(v[1]))) return {k:'num',v:Number(v[1])};
    }
    if (typeof v !== 'string') throw Error('Unsupported input ' + key);
    const child = get(v,depth+1);
    if (child.opcode === 'operator_not') return {k:'not',a:value(child,'OPERAND',depth+1)};
    const op = reverse.get(child.opcode);
    if (!op) throw Error('Unsupported reporter ' + child.opcode);
    const prefix = booleanOp(op) ? 'OPERAND' : 'NUM';
    return {k:'bin',op,a:value(child,prefix+'1',depth+1),b:value(child,prefix+'2',depth+1)};
  }
  function stack(next: string | null, depth: number): Stmt[] {
    const out: Stmt[] = [];
    while (next) {
      const b = get(next,depth), id = 'scratch_' + visited.size;
      next = b.next;
      const input = (k: string) => value(b,k,depth);
      const body = (key = 'SUBSTACK') => {
        const sub = b.inputs[key]?.[1];
        if (sub == null) return [];
        if (typeof sub !== 'string') throw Error('Invalid Scratch substack.');
        return stack(sub,depth+1);
      };
      switch (b.opcode) {
        case 'data_setvariableto': case 'data_changevariableby':
          out.push({id,kind:b.opcode === 'data_setvariableto' ? 'set':'change',name:identifier(b.fields.VARIABLE[0]),value:input('VALUE')}); break;
        case 'looks_say': out.push({id,kind:'print',value:input('MESSAGE')}); break;
        case 'data_deletealloflist':
          if (depth || out.length || !isOutput(b.fields.LIST[1])) throw Error('Unsupported list reset.');
          break;
        case 'data_addtolist':
          if (!isOutput(b.fields.LIST[1])) throw Error('Only the Graft Output list maps to print.');
          out.push({id,kind:'print',value:input('ITEM')}); break;
        case 'control_repeat': out.push({id,kind:'repeat',times:input('TIMES'),body:body()}); break;
        case 'control_if': case 'control_if_else':
          out.push({id,kind:'if',cond:input('CONDITION'),body:body(),...(b.opcode==='control_if_else'?{orelse:body('SUBSTACK2')}:{})}); break;
        case 'control_repeat_until': {
          const test = input('CONDITION');
          out.push({id,kind:'while',cond:test.k==='not'?test.a:{k:'not',a:test},body:body()}); break;
        }
        default: throw Error('Unsupported Scratch block ' + b.opcode);
      }
    }
    return out;
  }
  return stack(hat.next,0);
}
