import {test,expect} from 'vitest';
import {spawnSync} from 'node:child_process';
function session(kind,requests) {
  const input=requests.map((r,i)=>{
    const body=JSON.stringify(kind==='dap'?{seq:i+1,type:'request',command:r[0],arguments:r[1]}:{jsonrpc:'2.0',method:r[0],params:r[1],id:r[2]});
    return 'Content-Length: '+Buffer.byteLength(body)+'\r\n\r\n'+body;
  }).join('');
  const result=spawnSync(process.execPath,['scripts/graft.mjs',kind],{input,timeout:30000});
  if(result.error) throw result.error;
  expect(result.status,String(result.stderr)).toBe(0);
  let bytes=result.stdout;
  const messages=[];
  while(bytes.length){
    const n=bytes.indexOf('\r\n\r\n');
    expect(n).toBeGreaterThan(0);
    const size=Number(bytes.toString('ascii',0,n).split(':')[1]);
    messages.push(JSON.parse(bytes.toString('utf8',n+4,n+4+size)));
    bytes=bytes.subarray(n+4+size);
  }
  return messages;
}
test('LSP reloads UTF-8 documents and removes stale references',()=>{
  const textDocument={uri:'file:///sample.py'};
  const where={textDocument,position:{line:1,character:6}};
  const data=session('lsp',[['initialize',{},0],['textDocument/didOpen',{textDocument:{...textDocument,text:'x = "🌈"\nprint(x)\n'}}],
    ['textDocument/definition',where,1],['textDocument/didChange',{textDocument,contentChanges:[{text:'y = 1\n'}]}],
    ['textDocument/documentSymbol',{textDocument},2],['shutdown',{},3],['exit']]);
  expect(data.find(m=>m.id===1).result[0].range.start.line).toBe(0);
  expect(data.find(m=>m.id===2).result.map(s=>s.name)).toEqual(['y']);
},35000);
test('DAP simulator exposes snapshots and steps backwards',()=>{
  const data=session('dap',[['initialize'],['launch',{program:'examples/countdown.py'}],['setBreakpoints',{breakpoints:[{line:3}]}],
    ['configurationDone'],['continue'],['stackTrace'],['variables'],['stepBack'],['stackTrace'],['disconnect']]);
  expect(data.filter(m=>m.success===false)).toEqual([]);
  expect(data.find(m=>m.command==='variables').body.variables[0].name).toBe('count');
  const frames=data.filter(m=>m.command==='stackTrace').map(m=>m.body.stackFrames[0].line);
  expect(frames[0]).toBe(3);
  expect(frames[1]).not.toBe(3);
},35000);

import {report} from '../scripts/report.mjs';
test('block reviews escape source text and filenames',()=>{
  const page=report([{side:'added',depth:2,text:'<script>x</script>'}],'<img>','main');
  expect(page).not.toMatch(/<script|<img/);
  expect(page).toContain('1 added');
});

test('workspace index updates after edits, preserves other files and reports portable warnings',()=>{
  const a={uri:'file:///first.py'},b={uri:'file:///second.py'};
  const open=(doc,text)=>['textDocument/didOpen',{textDocument:{...doc,text}}];
  const search=id=>['workspace/symbol',{query:'score'},id];
  const data=session('lsp',[open(a,'score = 8 / 0\n'),open(b,'score = 3\n'),search(1),
    ['textDocument/hover',{textDocument:b,position:{line:0,character:0}},2],
    ['textDocument/didChange',{textDocument:a,contentChanges:[{text:'other = 1\n'}]}],search(3),
    ['textDocument/didClose',{textDocument:b}],search(4),['exit']]);
  const result=id=>data.find(m=>m.id===id).result;
  expect(data[0].params.diagnostics[0].message).toContain('zero');
  expect(result(1)).toHaveLength(2);
  expect(result(2).contents.value).toContain('number');
  expect(result(3).map(s=>s.location.uri)).toEqual([b.uri]);
  expect(result(4)).toEqual([]);
},35000);
