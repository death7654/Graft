// @vitest-environment jsdom
import {it,expect,beforeAll} from 'vitest';
import {readFile} from 'node:fs/promises';
import * as Blockly from 'blockly';
import {loadSyntax} from '../src/languages/syntaxAssets';
import {BUILTIN} from '../src/languages/builtin';
import {layout,toProgram} from '../src/components/blockly/BlocklyPane';
import {registerPacks} from '../src/components/blockly/customBlocks';
import {sourceIR,restoreSource} from '../src/languages/sourceIR';
import {editorAnalysis} from '../src/languages/editorAnalysis';
import {parseExpr} from '../src/languages/parser';
import {patchSource} from '../src/languages/patch';

const py=BUILTIN.find(l=>l.id==='python')!;
const rust=BUILTIN.find(l=>l.id==='rust')!;
beforeAll(async()=>{
  registerPacks(BUILTIN);
  await loadSyntax(async url=>new Uint8Array(await readFile(url.replace(/^\//,''))));
},30000);

const text='# \u03bb \u{1f331}\r\n\r\nprint(42)  # keep\r\n';
it('indexes concrete syntax and the typed print statement across UTF-8 and UTF-16',()=>{
  const doc=sourceIR(text,py,{path:'lib/demo.py'});
  expect(doc.cst[0]).toMatchObject({kind:'module',parent:-1});
  expect(doc.cst.filter(n=>n.kind==='comment').map(n=>text.slice(n.start,n.end))).toEqual(['# \u03bb \u{1f331}\r','# keep\r']);
  const start=Buffer.byteLength(text.slice(0,text.indexOf('print')));
  const [item]=doc.atByte(start);
  expect(item.statement).toMatchObject({kind:'print',value:{k:'num',v:42}});
  expect(item.span).toMatchObject({byteStart:start,byteEnd:start+9});
  expect(doc.atByte(start+9)).toEqual([]);
  expect(doc.byStatement.get(item.statement.id)).toBe(item);
  const restored=restoreSource(JSON.parse(JSON.stringify(doc.serialize())),py);
  expect([...restored.byId.keys()]).toEqual([item.id]);
  expect(restoreSource({path:'lib/demo.py',text},py).serialize()).toEqual(doc.serialize());
  expect(()=>restoreSource({...doc.serialize(),version:3},py)).toThrow();
  expect(()=>restoreSource(doc.serialize(),rust)).toThrow();
});

it('preserves original bytes through Blockly and limits edits to the selected literal',()=>{
  const ws=new Blockly.Workspace();
  try{
    const doc=sourceIR(text,py);
    Blockly.serialization.workspaces.load(layout(doc.parsed.prog!),ws);
    expect(ws.getTopBlocks(false).map(b=>b.type)).toEqual(['print']);
    const program=toProgram(ws);
    expect(Buffer.from(patchSource(text,program,py).text)).toEqual(Buffer.from(text));
    const stmt=program[0];
    if(stmt.kind!=='print')throw Error('Expected print');
    stmt.value={k:'num',v:73};
    expect(patchSource(text,program,py).text).toBe(text.replace('42','73'));
    expect(()=>patchSource(text,[],py)).toThrow();
    expect(doc.serialize().text).toBe(text);
  }finally{ws.dispose();}
});

it('reports unsupported syntax and preserves the native span',()=>{
  const doc=sourceIR('pub mod widgets;\n',rust);
  const issue=doc.issues.find(i=>i.blockId&&i.severity==='Unsupported');
  expect(issue?.span).toMatchObject({byteStart:0,byteEnd:16});
  expect(doc.parsed.prog).toBeDefined();
  expect(sourceIR('if :',py).issues.some(i=>i.severity==='Error')).toBe(true);
});

it('measures warmed source mapping for 100 statements',()=>{
  const src='print(42)\n'.repeat(100);
  sourceIR(src,py);
  const times=Array.from({length:20},()=>{
    const t=performance.now();
    const doc=sourceIR(src,py);
    const elapsed=performance.now()-t;
    expect(doc.byId.size).toBe(100);
    return elapsed;
  }).sort((a,b)=>a-b);
  console.log('sourceIR 100 statements, 20 runs, p95 ms',times[18].toFixed(2));
});

import {commitFile,dispatchFile,type FileEdit} from '../src/components/blockly/fileCommands';
import type {SourceFile} from '../src/languages/project';
import {ProgramCommands} from '../src/components/blockly/programCommands';

it('maps nested operands independently and edits the last duplicate across CRLF',()=>{
  const original='# \u03bb\r\nprint(2 + (2 *\r\n    2)) # 2\r\n';
  const doc=sourceIR(original,py);
  const program=doc.parsed.prog!;
  const position=original.indexOf('2))');
  const sites=doc.expressions.atByte(Buffer.byteLength(original.slice(0,position)));
  expect(sites.map(s=>s.expression.k)).toEqual(['num','bin','bin']);
  expect(new Set(sites.map(s=>s.id)).size).toBe(3);
  const last=sites[0].expression;
  if(last.k!=='num')throw Error('Expected numeric operand');
  last.v=7;
  const patch=patchSource(original,program,py);
  expect(patch.text).toBe(original.replace('2))','7))'));
  expect(patch.patches[0]).toMatchObject({start:position,line:3,column:5});
});

it('extracts scoped visibility from Rust grammar nodes only',()=>{
  const doc=sourceIR('// pub struct Hidden;\npub(in crate::x) fn work() {}',rust);
  expect(doc.facts.map(f=>f.payload)).toEqual([{kind:'visibility',scope:'crate::x',declaration:'function_item'}]);
  expect(sourceIR('# pub\nprint(1)',py).facts).toEqual([]);
});

it('stages a replacement, rolls back a live decode failure and prevents stale dispatch',()=>{
  const commands=new ProgramCommands();
  const workspace=new Blockly.Workspace();
  const events:string[]=[];
  commands.subscribe(event=>events.push(event.type));
  let fail=false;
  const detach=commands.bind(workspace,{encode:layout,decode:w=>{
    if(fail&&w===workspace)throw Error('Live decode failed');
    return toProgram(w);
  }});
  try{
    const replace=(value:number)=>commands.dispatch({type:'replace',entry:false,
      program:[{id:'print',kind:'print',value:{k:'num',v:value}}]});
    replace(2);
    const before=Blockly.serialization.workspaces.save(workspace);
    fail=true;
    expect(()=>replace(3)).toThrow('Live decode failed');
    expect(Blockly.serialization.workspaces.save(workspace)).toEqual(before);
    expect(events).toEqual(['committed','rejected']);
    expect(Blockly.Events.isEnabled()).toBe(true);
    detach();
    expect(()=>replace(4)).toThrow();
  }finally{workspace.dispose();}
});

it('keeps existing expression IDs across insertions and record migration',()=>{
  const path='demo.py';
  const text='print(2)\nprint(4)\n';
  const first=sourceIR(text,py,{path});
  const next=sourceIR('print(1)\n'+text,py,{path},undefined,first.identity);
  const originalIds=[...first.expressions.byId.keys()];
  expect(originalIds).toHaveLength(2);
  expect([...next.expressions.byId.keys()].slice(1)).toEqual(originalIds);
  const record=next.serialize();
  expect(restoreSource(record,py).serialize()).toEqual(record);
  expect(restoreSource({version:1,path,text,language:'python'},py).serialize()).toEqual(first.serialize());
  expect(()=>restoreSource({...record,ordinals:[0,0,0]},py)).toThrow('Duplicate');
  expect(()=>restoreSource({...record,ordinals:[1,-1,0]},py)).toThrow('Invalid');
});

it('groups Apply as one native undo step and restores the entry flag on replay',()=>{
  const workspace=new Blockly.Workspace();
  const commands=new ProgramCommands();
  const detach=commands.bind(workspace,{encode:layout,decode:toProgram});
  const restored:(boolean|undefined)[]=[];
  const sources:(string|undefined)[]=[];
  commands.subscribe(e=>{if(e.type==='restored')sources.push(e.source?.text);});
  commands.subscribe(e=>{if(e.type==='restored')restored.push(e.hasMain);});
  try{
    commands.dispatch({type:'replace',program:sourceIR('print(1)',py).parsed.prog!,entry:false});
    commands.dispatch({type:'replace',program:sourceIR('print(2)',py).parsed.prog!,entry:true,previousMain:false,
      previousSource:sourceIR('print(1)',py).serialize(),source:sourceIR('print(2)',py).serialize()});
    expect(workspace.getUndoStack()).toHaveLength(2);
    workspace.undo(false);
    expect(toProgram(workspace)[0]).toMatchObject({value:{v:1}});
    expect(workspace.getBlocksByType('program_entry',false)).toHaveLength(0);
    workspace.undo(true);
    expect(toProgram(workspace)[0]).toMatchObject({value:{v:2}});
    expect(workspace.getBlocksByType('program_entry',false)).toHaveLength(1);
    expect(restored).toEqual([false,true]);
    expect(sources).toEqual(['print(1)','print(2)']);
    workspace.undo(false);
    commands.dispatch({type:'replace',program:[],entry:false});
    expect(workspace.getRedoStack()).toHaveLength(0);
    commands.clearHistory();
    expect(workspace.getUndoStack()).toHaveLength(0);
  }finally{detach();workspace.dispose();}
});

it('keeps native edits and replacement redo isolated across tabs and a JSON restart',()=>{
  const first=new ProgramCommands();
  const w=new Blockly.Workspace();
  const fresh=new Blockly.Workspace();
  const adapter={encode:layout,decode:toProgram};
  first.bind(w,adapter);
  try{
    first.enterFile(0,'python',[],false);
    const one=first.dispatch({type:'replace',program:sourceIR('print(1)',py).parsed.prog!,entry:false});
    const block=w.getBlocksByType('num',false)[0];
    Blockly.Events.disable();
    try{block.setFieldValue(9,'V');}finally{Blockly.Events.enable();}
    w.fireChangeListener(new Blockly.Events.BlockChange(block,'field','V',1,9));
    const nine=toProgram(w);
    expect(first.snapshotProgram(0,'python',one)).toEqual(nine);
    expect(first.snapshotProgram(1,'python',one)).toBe(one);
    expect(first.snapshotProgram(0,'rust',one)).toBe(one);
    expect(first.enterFile(1,'python',[],false)).toBe(false);
    expect(w.getUndoStack()).toHaveLength(0);
    first.dispatch({type:'replace',program:one,entry:false});
    expect(first.enterFile(0,'python',nine,false)).toBe(true);
    w.undo(false);
    expect(w.getBlockById(block.id)?.getFieldValue('V')).toBe(1);
    w.undo(false);
    expect(toProgram(w)).toEqual([]);
    const restarted=new ProgramCommands(JSON.parse(JSON.stringify(first.histories())));
    restarted.bind(fresh,adapter);
    expect(restarted.enterFile(0,'python',[],false)).toBe(true);
    fresh.undo(true);
    fresh.undo(true);
    expect(fresh.getBlockById(block.id)?.getFieldValue('V')).toBe(9);
    restarted.removeFile(0);
    expect(restarted.enterFile(0,'python',one,false)).toBe(true);
    expect(fresh.getUndoStack()).toHaveLength(1);
  }finally{fresh.dispose();w.dispose();}
});

it('rejects stale language, program, entry and history schema without touching live blocks',()=>{
  const w=new Blockly.Workspace();
  const commands=new ProgramCommands();
  const adapter={encode:layout,decode:toProgram};
  commands.bind(w,adapter);
  try{
    commands.enterFile(0,'python',[],false);
    const program=commands.dispatch({type:'replace',program:sourceIR('print(1)',py).parsed.prog!,entry:false});
    const [record]=commands.histories();
    for(const [language,expected,entry,data] of [
      ['rust',program,false,record.data],['python',[],false,record.data],
      ['python',program,true,record.data],['python',program,false,'{}']
    ] as const){
      const restored=new ProgramCommands([{...record,data}]);
      restored.bind(w,adapter);
      expect(restored.enterFile(0,language,expected,entry)).toBe(false);
      expect(w.getUndoStack()).toHaveLength(0);
      expect(toProgram(w)).toEqual(program);
    }
  }finally{w.dispose();}
});

it('patches just the selected operator in nested multiline expressions',()=>{
  const original='# \u03bb\r\nprint(2 + (3 +\r\n  4)) # +\r\n';
  const doc=sourceIR(original,py);
  const start=original.indexOf('3 +')+2;
  const [inner]=doc.expressions.atByte(Buffer.byteLength(original.slice(0,start)));
  expect(inner.token).toMatchObject({start,end:start+1});
  if(inner.expression.k!=='bin')throw Error('Expected binary expression');
  inner.expression.op='-';
  const result=patchSource(original,doc.parsed.prog!,py);
  expect(result.text).toBe(original.replace('3 +','3 -'));
  expect(result.patches).toMatchObject([{line:2,original:'+',replacement:'-'}]);
});

it('rejects operator edits that regroup the expression or lack a grammar token',()=>{
  const original='print(2 + 3 * 4)';
  const doc=sourceIR(original,py);
  const root=doc.expressions.atByte(original.indexOf('+'))[0].expression;
  if(root.k!=='bin')throw Error('Expected binary expression');
  root.op='*';
  expect(()=>patchSource(original,doc.parsed.prog!,py)).toThrow();
  root.op='unsupported';
  expect(()=>patchSource(original,doc.parsed.prog!,py)).toThrow();
});

it('associates stacked decorators with the correct class and method',()=>{
  const doc=sourceIR('# @hidden\n@outer\n@inner(1)\nclass Box:\n    @staticmethod\n    def work():\n        pass\n',py);
  expect(doc.facts.map(f=>f.payload)).toEqual([
    {kind:'decorator',expression:'outer',declaration:'class_definition',name:'Box'},
    {kind:'decorator',expression:'inner(1)',declaration:'class_definition',name:'Box'},
    {kind:'decorator',expression:'staticmethod',declaration:'function_definition',name:'work'}
  ]);
});

it('distinguishes C++ access labels from inheritance and comments',()=>{
  const cpp=BUILTIN.find(l=>l.id==='cpp')!;
  const doc=sourceIR('class Box : public Base { /* private: */ protected: int x; public: void run(); };',cpp);
  expect(doc.facts.map(f=>f.payload)).toEqual([
    {kind:'access',scope:'protected',declaration:'class_specifier'},
    {kind:'access',scope:'public',declaration:'class_specifier'}
  ]);
});

it('undoes clear and sample edits together with the applied source record',()=>{
  const w=new Blockly.Workspace();
  const commands=new ProgramCommands();
  commands.bind(w,{encode:layout,decode:toProgram});
  let files:SourceFile[]=[{name:'one',program:[]}];
  commands.subscribe(event=>{
    if(event.type==='restored')files=commitFile(files,0,event);
  });
  const perform=(edit:FileEdit)=>{
    files=commitFile(files,0,dispatchFile(commands,files,0,'python',edit));
  };
  try{
    const doc=sourceIR('print(42)',py);
    perform({kind:'apply',source:doc.serialize(),program:doc.parsed.prog!});
    perform({kind:'sample',program:sourceIR('print(2)',py).parsed.prog!});
    perform({kind:'clear'});
    expect(w.getUndoStack()).toHaveLength(3);
    expect(files[0].program).toEqual([]);
    w.undo(false);
    expect(files[0].program[0]).toMatchObject({value:{v:2}});
    expect(files[0].appliedSource).toBeUndefined();
    w.undo(false);
    expect(files[0].appliedSource?.text).toBe('print(42)');
    w.undo(true);
    w.undo(true);
    expect(files[0].program).toEqual([]);
    expect(files[0].appliedSource).toBeUndefined();
  }finally{w.dispose();}
});

it.each([
  ['java','class Demo { public static void main(String[] argv) { System.out.println("hi"); } }'],
  ['csharp','class Demo { public static void Main(string[] argv) { System.Console.WriteLine("hi"); } }'],
])('shows the detected %s entry even when the class stays native', (id,source)=>{
  const lang=BUILTIN.find(l=>l.id===id)!;
  const doc=sourceIR(source,lang);
  const program=doc.parsed.prog!;
  expect(doc.parsed.report.present_counts.Entrypoint).toBe(1);
  expect(program.some(s=>s.kind==='custom'&&s.block===id+'.native_unit')).toBe(true);
  const w=new Blockly.Workspace();
  const commands=new ProgramCommands();
  commands.bind(w,{encode:layout,decode:toProgram});
  try{
    const commit=dispatchFile(commands,[{name:'Demo',program:[]}],0,id,{kind:'apply',program,hasMain:true,source:doc.serialize()});
    expect(w.getBlocksByType('program_entry',false)).toHaveLength(1);
    expect(toProgram(w)).toEqual(commit.program);
    expect(commit.program).toMatchObject([{block:id+'.native_unit',sourceScope:'file',fields:{code:source}}]);
  }finally{w.dispose();}
});

it('keeps function roots disconnected and rolls back a created main and project pin',()=>{
  const w=new Blockly.Workspace();
  const commands=new ProgramCommands();
  commands.bind(w,{encode:layout,decode:toProgram});
  let files:SourceFile[]=[{name:'lib',program:[]},{name:'old',program:[],entry:true},{name:'other',program:[]}];
  const perform=(edit:FileEdit)=>{
    files=commitFile(files,0,dispatchFile(commands,files,0,'rust',edit));
  };
  commands.subscribe(event=>{
    if(event.type==='restored')files=commitFile(files,0,event);
  });
  try{
    const definition=sourceIR('def probe():\n    return 1',py).parsed.prog![0];
    if(definition.kind!=='function')throw Error('Expected a function');
    perform({kind:'function',definition});
    const id=files[0].program[0].id;
    expect(id).not.toBe(definition.id);
    perform({kind:'function',definition});
    expect(files[0].program).toHaveLength(1);
    expect(files[0].program[0].id).toBe(id);
    const depth=w.getUndoStack().length;
    expect(()=>perform({kind:'start',call:'unknown'})).toThrow();
    expect(w.getUndoStack()).toHaveLength(depth);
    expect(files[1].entry).toBe(true);
    perform({kind:'start',call:'probe'});
    expect(files[0]).toMatchObject({entry:true,hasMain:true});
    expect(w.getTopBlocks(false).map(b=>b.type).sort()).toEqual(['function_def','program_entry']);
    expect(files[0].program[1]).toMatchObject({kind:'invoke',name:'probe'});
    w.undo(false);
    expect(files[1].entry).toBe(true);
    expect(files[0].hasMain).toBe(false);
    expect(w.getTopBlocks(false).map(b=>b.type)).toEqual(['function_def']);
    w.undo(true);
    expect(files[0].entry).toBe(true);
    files=files.map((file,i)=>({...file,entry:i===2}));
    w.undo(false);
    expect(files[2].entry).toBe(true);
  }finally{w.dispose();}
});

it('leaves a project intact when the live workspace rejects a file edit',()=>{
  const w=new Blockly.Workspace();
  const commands=new ProgramCommands();
  const files:SourceFile[]=[{name:'one',program:[],entry:true}];
  commands.bind(w,{encode:layout,decode:target=>{
    if(target===w)throw Error('Rejected live workspace');
    return toProgram(target);
  }});
  try{
    const before=Blockly.serialization.workspaces.save(w);
    expect(()=>dispatchFile(commands,files,0,'python',{
      kind:'sample',program:sourceIR('print(7)',py).parsed.prog!
    })).toThrow('Rejected live workspace');
    expect(Blockly.serialization.workspaces.save(w)).toEqual(before);
    expect(w.getUndoStack()).toHaveLength(0);
    expect(files[0]).toEqual({name:'one',program:[],entry:true});
  }finally{w.dispose();}
});

it('stages project edits without publishing blocks, metadata or undo events',()=>{
  const w=new Blockly.Workspace();
  const commands=new ProgramCommands();
  const events:string[]=[];
  commands.subscribe(event=>events.push(event.type));
  try{
    const program=sourceIR('print(8)',py).parsed.prog!;
    commands.bind(w,{encode:layout,decode:toProgram});
    commands.stage(program,false);
    expect(w.getAllBlocks(false)).toHaveLength(0);
    commands.bind(w,{encode:layout,decode:()=>[]});
    expect(()=>commands.stage(program,false)).toThrow(/drop or change/);
    expect(Blockly.Events.isEnabled()).toBe(true);
    expect(w.getUndoStack()).toHaveLength(0);
    expect(events).toEqual([]);
  }finally{w.dispose();}
});

it('protects quoted text during pack-specific rewrites',()=>{
  const js=BUILTIN.find(lang=>lang.id==='javascript')!;
  expect(parseExpr('"items.length"',js)).toEqual({k:'str',v:'items.length'});
  expect(parseExpr("'items.length' + items.length",js)).toEqual({
    k:'bin',op:'+',a:{k:'str',v:'items.length'},b:{k:'len',a:{k:'var',n:'items'}}
  });
  expect(parseExpr('"data[(pos) as usize]"',rust)).toEqual({k:'str',v:'data[(pos) as usize]'});
  expect(parseExpr('"0" + "1" + "0"',js)).toMatchObject({
    k:'bin',a:{a:{v:'0'},b:{v:'1'}},b:{v:'0'}
  });
});

it('uses separate concrete spans for the enclosing length and nested call',()=>{
  const source='print(len(fetch_items()))';
  const doc=sourceIR(source,py);
  const sites=doc.expressions.atByte(source.indexOf('fetch_items'));
  expect(sites.map(s=>source.slice(s.span.start,s.span.end))).toEqual(['fetch_items()','len(fetch_items())']);
});

it('maps nested custom value blocks without assigning the print wrapper to a child',()=>{
  const source='print(abs(abs(7)))';
  const doc=sourceIR(source,py);
  const sites=doc.expressions.atByte(source.indexOf('7'));
  expect(sites.map(s=>source.slice(s.span.start,s.span.end))).toEqual(['7','abs(7)','abs(abs(7))']);
  expect(doc.expressions.incomplete.size).toBe(0);
});

it('distinguishes a member length from its enclosing call',()=>{
  const js=BUILTIN.find(lang=>lang.id==='javascript')!;
  const source='console.log(items.length);';
  const doc=sourceIR(source,js);
  const length=doc.expressions.atByte(source.indexOf('length')).find(site=>site.expression.k==='len');
  expect(length&&source.slice(length.span.start,length.span.end)).toBe('items.length');
});

it('preserves a boolean token when its numeric block is toggled',()=>{
  const source='print(True) # True\n';
  const doc=sourceIR(source,py);
  const literal=doc.expressions.atByte(source.indexOf('True'))[0].expression;
  if(literal.k!=='num')throw Error('Expected boolean lowered to numeric value');
  literal.v=0;
  expect(patchSource(source,doc.parsed.prog!,py).text).toBe('print(False) # True\n');
  literal.v=5;
  expect(()=>patchSource(source,doc.parsed.prog!,py)).toThrow();
});

it('maps an R index in source coordinates without shifting unrelated repeated values',()=>{
  const r=BUILTIN.find(lang=>lang.id==='r')!;
  const source='print(items[2] + 2)\r\n';
  const doc=sourceIR(source,r);
  const index=doc.expressions.atByte(source.indexOf('2'))[0].expression;
  if(index.k!=='num')throw Error('Expected a numeric index');
  expect(index.v).toBe(1);
  index.v=3;
  expect(patchSource(source,doc.parsed.prog!,r).text).toBe('print(items[4] + 2)\r\n');
});

it('bounds source mapping guidance without mutating manifest diagnostics',()=>{
  const doc=sourceIR('print(4)',py);
  const before=[...doc.parsed.report.diagnostics];
  doc.issues=Array.from({length:100},(_,i)=>({severity:'Info' as const,
    message:'Missing range '+i,span:{start:0,end:8,byteStart:0,byteEnd:8}}));
  const data=editorAnalysis(doc);
  expect(data.mapping.total).toBe(100);
  expect(data.mapping.notes).toHaveLength(80);
  expect(data.mapping.notes[0]).toMatchObject({start:0,end:8,message:'Missing range 0'});
  expect(data.result.report.diagnostics).toEqual(before);
});

it('maps the written zero in range(0) without creating a phantom start token',()=>{
  const source='for step in range(0):\n    print(step)\n';
  const doc=sourceIR(source,py);
  const loop=doc.parsed.prog![0];
  if(loop.kind!=='for'||loop.to.k!=='num')throw Error('Expected numeric stop');
  expect(doc.expressions.implicit.has(loop.from)).toBe(true);
  expect(doc.expressions.byExpression.has(loop.from)).toBe(false);
  expect(doc.expressions.incomplete.size).toBe(0);
  expect(doc.expressions.byExpression.get(loop.to)?.token?.start).toBe(source.indexOf('0'));
  loop.to.v=8;
  expect(patchSource(source,[loop],py).text).toBe(source.replace('range(0)','range(8)'));
});

it('inserts a range start alongside a simultaneous stop change at the same offset',()=>{
  const source='for step in range(0):  # keep 0\r\n    print(step)\r\n';
  const [loop]=sourceIR(source,py).parsed.prog!;
  if(loop.kind!=='for')throw Error('Expected range');
  loop.from={k:'num',v:2};
  loop.to={k:'num',v:7};
  expect(patchSource(source,[loop],py).text).toBe(source.replace('range(0)','range(2, 7)'));
});

it('keeps two explicit zero bounds individually editable',()=>{
  const source='for step in range(0, 0):\n    print(step)\n';
  const doc=sourceIR(source,py);
  const [loop]=doc.parsed.prog!;
  if(loop.kind!=='for')throw Error('Expected range');
  expect(doc.expressions.implicit.size).toBe(0);
  loop.from={k:'num',v:3};
  expect(patchSource(source,[loop],py).text).toBe(source.replace('range(0, 0)','range(3, 0)'));
});

it('maps the unary source span while keeping its synthesized zero out of token matching',()=>{
  const source='print(-(x + 0) + 0)  # 0\r\n';
  const doc=sourceIR(source,py);
  const [stmt]=doc.parsed.prog!;
  if(stmt.kind!=='print'||stmt.value.k!=='bin'||stmt.value.a.k!=='bin'||stmt.value.b.k!=='num')
    throw Error('Expected a negated expression plus zero');
  const minus=stmt.value.a;
  const site=doc.expressions.byExpression.get(minus)!;
  expect(source.slice(site.span.start,site.span.end)).toBe('-(x + 0)');
  expect(site.token).toBeUndefined();
  expect(doc.expressions.implicit.has(minus.a)).toBe(true);
  expect(doc.expressions.byExpression.has(minus.a)).toBe(false);
  stmt.value.b.v=9;
  expect(patchSource(source,[stmt],py).text).toBe('print(-(x + 0) + 9)  # 0\r\n');
});

it('does not turn a change to a synthesized zero into a real literal edit',()=>{
  const source='print(-x + 0)\n';
  const [stmt]=sourceIR(source,py).parsed.prog!;
  if(stmt.kind!=='print'||stmt.value.k!=='bin'||stmt.value.a.k!=='bin')
    throw Error('Expected unary lowering');
  stmt.value.a.a={k:'num',v:4};
  expect(()=>patchSource(source,[stmt],py)).toThrow(/synthesized operand/);
});

it('treats explicit subtraction as fully editable even next to a unary minus',()=>{
  const source='print(0 - x + -y)\n';
  const doc=sourceIR(source,py);
  const zero=doc.expressions.atByte(source.indexOf('0')).find(s=>s.expression.k==='num')?.expression;
  if(zero?.k!=='num')throw Error('Expected written zero');
  zero.v=6;
  expect(patchSource(source,doc.parsed.prog!,py).text).toBe('print(6 - x + -y)\n');
});

it('does not bind an R index adjustment to an unrelated written one',()=>{
  const r=BUILTIN.find(l=>l.id==='r')!;
  const source='print(items[i] + 1)\n';
  const doc=sourceIR(source,r);
  const [stmt]=doc.parsed.prog!;
  if(stmt.kind!=='print'||stmt.value.k!=='bin'||stmt.value.a.k!=='idx'||
     stmt.value.a.b.k!=='bin'||stmt.value.b.k!=='num')throw Error('Expected adjusted index');
  const offset=stmt.value.a.b;
  expect(doc.expressions.implicit.has(offset.b)).toBe(true);
  expect(doc.expressions.byExpression.get(offset)?.token).toBeUndefined();
  expect(doc.expressions.byExpression.get(stmt.value.b)?.token?.start).toBe(source.indexOf('1'));
  stmt.value.b.v=5;
  expect(patchSource(source,[stmt],r).text).toBe('print(items[i] + 5)\n');
});
