import {beforeAll,expect,it} from 'vitest';
import {readFile} from 'node:fs/promises';
import {BUILTIN} from '../src/languages/builtin';
import {loadSyntax} from '../src/languages/syntaxAssets';
import {importProject} from '../src/languages/importProject';
import {reviewSource} from '../src/languages/patch';
import {generate} from '../src/languages/generator';
import {sourceTree} from '../src/languages/sourceTree';
import {prepareWorkspace} from '../src/services/openWorkspace';
import {readSourceBytes,sourceBytes} from '../src/services/sourceBytes';
import {reviewArchive} from '../src/services/reviewArchive';

beforeAll(async()=>{
  await loadSyntax(async url=>new Uint8Array(await readFile(url.replace(/^\//,''))),new Set(['rust','typescript']));
},30000);

async function unpack(blob:Blob){
  const bytes=await blob.arrayBuffer(),view=new DataView(bytes);
  const entries=new Map<string,Uint8Array>();
  let offset=0;
  while(view.getUint32(offset,true)===0x04034b50){
    const size=view.getUint32(offset+18,true),length=view.getUint16(offset+26,true);
    const name=new TextDecoder().decode(new Uint8Array(bytes,offset+30,length));
    offset+=30+length+view.getUint16(offset+28,true);
    entries.set(name,new Uint8Array(bytes,offset,size));
    offset+=size;
  }
  expect(view.getUint32(offset,true)).toBe(0x02014b50);
  return entries;
}

it('applies only the reviewed TypeScript edit after reopening a mixed Rust project',async()=>{
  const originals=new Map([
    ['src/main.rs',sourceBytes('fn main() {\r\n    println!("42");\r\n}\r\n','utf8-bom')],
    ['web/main.ts',sourceBytes('console.log(42);\r\n','utf16le')],
    ['notes.txt',sourceBytes('review \u03bb \u{1f331}\r\n42\n','utf16be')],
    ['Cargo.toml',sourceBytes('[package]\nname = "demo"')]
  ]);
  const imported=importProject([...originals].map(([path,bytes])=>({
    path:'repo/'+path,...readSourceBytes(bytes.buffer)
  })),BUILTIN)!;
  const project=prepareWorkspace(JSON.stringify(imported),{name:'mixed',mode:'import',language:'rust'},BUILTIN.map(p=>p.id));
  const {files,other}=project;
  expect(files.some(f=>f.original?.path==='repo/src/main.rs')).toBe(true);
  const index=files.findIndex(f=>f.original?.path==='repo/web/main.ts');
  const file=files[index],stmt=file.program[0];
  if(stmt.kind!=='print')throw Error('Expected a TypeScript console block');
  stmt.value={k:'num',v:73};
  const ts=BUILTIN.find(p=>p.id==='typescript')!;
  const plan=reviewSource(file.original!,file.program,ts,ts,generate(file.program,ts).lines);
  expect(plan.generated).toBeUndefined();
  expect(plan.patches).toMatchObject([{original:'42',replacement:'73'}]);
  const entries=await unpack(reviewArchive(files,other,index,plan));
  expect(entries.size).toBe(originals.size);
  for(const [name,bytes] of originals){
    expect(entries.get(name)).toEqual(name==='web/main.ts'?sourceBytes('console.log(73);\r\n','utf16le'):bytes);
  }
  expect(file.original!.text).toBe('console.log(42);\r\n');
  stmt.value={k:'num',v:74};
  expect(()=>reviewArchive(files,other,index,plan)).toThrow(/blocks changed/);
  stmt.value={k:'num',v:73};
  expect(()=>reviewArchive(files,other,index,{...plan,text:'unreviewed'})).toThrow();
  expect(()=>reviewArchive(files,other,index,{...plan,generated:{filename:'out',reason:'translation',original:''}})).toThrow();
  file.original!.text='console.log(99);\r\n';
  expect(()=>reviewArchive(files,other,index,plan)).toThrow();
});

it('rejects traversal before removing a shared folder prefix',()=>{
  expect(()=>sourceTree([],[{path:'../source.ts',text:'',reason:'text'}])).toThrow();
});

it('keeps an editable constant between opaque TypeScript declarations in source order',()=>{
  const ts=BUILTIN.find(pack=>pack.id==='typescript')!;
  const text='export type Item = { key: string };\r\nconst count=50; // retain\r\nexport class Catalog {}\r\n';
  const mixed=importProject([{path:'sample.ts',text}],BUILTIN)!;
  const program=mixed.files[0].program;
  const constant=program.find(s=>s.kind==='set');
  if(constant?.kind!=='set')throw Error('Missing constant');
  expect(constant.sourceScope).toBe('file');
  constant.value={k:'num',v:51};
  const plan=reviewSource({path:'sample.ts',text},program,ts,ts,generate(program,ts).lines);
  expect(plan.generated).toBeUndefined();
  expect(plan.text).toBe(text.replace('50','51'));
  constant.value={k:'bin',op:'+',a:{k:'num',v:50},b:{k:'num',v:1}};
  const code=generate(program,ts).lines.map(line=>line.text).join('\n');
  expect(code).toMatch(/export type Item[\s\S]*const count = 50 \+ 1;[\s\S]*export class Catalog/);
});
