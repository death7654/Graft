import {beforeAll,expect,it,vi} from 'vitest';
import rustExtension from '../src/languages/modules/rust/semantic';
import {validatePack} from '../src/languages/pack';
import {simulatorIssues} from '../src/languages/simulatorContract';
import {readFile} from 'node:fs/promises';
import {BUILTIN} from '../src/languages/builtin';
import {semanticNotes} from '../src/languages/semanticNotes';
import {semanticLanguages} from '../src/languages/sdk';
import {sourceIR} from '../src/languages/sourceIR';
import {loadSyntax} from '../src/languages/syntaxAssets';
import {spanLookup} from '../src/languages/spanLookup';
import {patchSource} from '../src/languages/patch';

beforeAll(async()=>{
  await loadSyntax(async url=>new Uint8Array(await readFile(url.replace(/^\//,''))));
},30000);

const pack=(id:string)=>BUILTIN.find(lang=>lang.id===id)!;
it('registers a distinct semantic extension per built-in pack',()=>{
  expect(semanticLanguages).toEqual(BUILTIN.map(lang=>lang.id).sort());
});

it('checks simulator contracts across the complete built-in catalog',()=>{
  expect(BUILTIN).toHaveLength(11);
  for(const p of BUILTIN)for(const block of p.customBlocks??[])
    expect(simulatorIssues(block),p.id+'.'+block.id).toEqual([]);
});

it.each([
  [{sim:'imaginary'},'unknown simulator operation'],
  [{sim:'constructor'},'unknown simulator operation'],
  [{sim:'falsey'},'requires a value block'],
  [{sim:'list_set'},'requires input index'],
  [{sim:'list_each'},'requires a container'],
  [{valueType:'untyped'},'unknown valueType'],
  [{sim:'increment',nativeOnly:true},'conflicts with native'],
])('refuses invalid simulator contracts %j',(override,reason)=>{
  const p=pack('cpp');
  const block=p.customBlocks!.find(b=>b.sim==='increment')!;
  const result=validatePack({...p,customBlocks:p.customBlocks!.map(b=>b===block?{...b,...override}:b)});
  expect(result.pack).toBeUndefined();
  expect(result.errors.join(' ')).toContain(reason);
});

it('keeps the parsed program when an extension reports incorrect UTF-8 offsets or duplicates',()=>{
  const text='// 🌱\npub fn demo() {}';
  const rust=pack('rust');
  const normal=sourceIR(text,rust);
  expect(normal.facts).toHaveLength(1);
  const analyze=rustExtension.analyze;
  const spy=vi.spyOn(rustExtension,'analyze');
  try{
    for(const duplicate of [false,true]){
      spy.mockImplementationOnce((source,tree)=>{
        const [fact]=analyze(source,tree);
        return duplicate?[fact,fact]:[{...fact,span:{...fact.span,byteStart:fact.span.start}}];
      });
      const doc=sourceIR(text,rust);
      expect(doc.parsed.prog).toEqual(normal.parsed.prog);
      expect(doc.facts).toEqual([]);
      expect(doc.parsed.report.diagnostics.join(' ')).toContain(duplicate?'Duplicate semantic':'Inconsistent semantic');
    }
  }finally{spy.mockRestore();}
});

const examples=[
  ['c','#include <stddef.h>\n#include "mine.h"\n// #include "skip.h"\n',[
    {kind:'include',lookup:'system',target:'stddef.h'},
    {kind:'include',lookup:'local',target:'mine.h'}
  ]],
  ['java','@Deprecated class Box { @SuppressWarnings("unused") void f() {} }',[
    {kind:'annotation',name:'Deprecated',arguments:false},
    {kind:'annotation',name:'SuppressWarnings',arguments:true}
  ]],
  ['csharp','[Obsolete] public class Box { /* [Ignore] */ }',[
    {kind:'attributes',declaration:'class_declaration',source:'[Obsolete]'}
  ]],
  ['javascript','class Box { #value = 1; #read() { return this.#value; } static {} }',[
    {kind:'privateMember',name:'#value',member:'field'},
    {kind:'privateMember',name:'#read',member:'method'},
    {kind:'staticInitializer'}
  ]],
  ['lua','local size <const> = 1\nfunction Box:read() return size end\nBox:read()',[
    {kind:'bindingAttribute',attribute:'const'},
    {kind:'method',receiver:'Box',name:'read'}
  ]],
  ['r','1 -> x\nx ->> y\nz <- y |> sum()\n# ignored -> name\n',[
    {kind:'assignment',direction:'right',superassignment:false},
    {kind:'assignment',direction:'right',superassignment:true},
    {kind:'assignment',direction:'left',superassignment:false},
    {kind:'pipeline',operator:'|>'}
  ]],
  ['ruby','class Child < Parent\n  def f\n    work\n  rescue\n    nil\n  ensure\n    cleanup\n  end\nend\n',[
    {kind:'inheritance',base:'Parent'},
    {kind:'exceptionHandler',clause:'rescue'},
    {kind:'exceptionHandler',clause:'ensure'}
  ]],
  ['typescript','// \u{1f331}\r\ninterface Box<T> { value: T }\ntype Count = number;\nconst n = 1 satisfies Count;',[
    {kind:'typeDeclaration',form:'interface',name:'Box'},
    {kind:'typeParameter',name:'T',declaration:'InterfaceDeclaration'},
    {kind:'typeDeclaration',form:'alias',name:'Count'},
    {kind:'satisfies'}
  ]]
] as const;

for(const [language,source,expected] of examples){
  it('maps '+language+' facts from grammar spans without comment or call noise',()=>{
    const doc=sourceIR(source,pack(language));
    expect(doc.facts.map(f=>f.payload)).toEqual(expected);
    const learning=semanticNotes(doc.facts);
    expect(learning.notes).toHaveLength(expected.length);
    for(const fact of doc.facts){
      const {start,end,byteStart,byteEnd}=fact.span;
      expect(Buffer.byteLength(source.slice(0,start))).toBe(byteStart);
      expect(Buffer.byteLength(source.slice(0,end))).toBe(byteEnd);
      expect(doc.factsAtByte(byteStart)).toContain(fact);
      expect(doc.factsAtByte(byteEnd)).not.toContain(fact);
    }
  });
}

it('indexes TypeScript compiler expressions without including leading trivia',()=>{
  const source='// \u03bb\r\nconsole.log(12 + 23);\r\n';
  const doc=sourceIR(source,pack('typescript'),{path:'example.ts'});
  expect(doc.cst[0]).toMatchObject({kind:'SourceFile',start:0,end:source.length,parent:-1});
  const pos=source.indexOf('+');
  const operator=doc.expressions.atByte(Buffer.byteLength(source.slice(0,pos)))[0];
  expect(operator.token).toMatchObject({start:pos,end:pos+1});
  if(operator.expression.k!=='bin')throw Error('Expected binary operation');
  operator.expression.op='-';
  expect(patchSource(source,doc.parsed.prog!,pack('typescript')).text).toBe(source.replace('+','-'));
});

it('keeps Python quote style and distinguishes signed from unsigned values',()=>{
  const source="print('one') # 'one'\r\nprint(-7 + 7)\r\n";
  const doc=sourceIR(source,pack('python'));
  const literal=doc.expressions.atByte(source.indexOf('one'))[0].expression;
  const negative=doc.expressions.atByte(source.indexOf('-7'))[0].expression;
  if(literal.k!=='str'||negative.k!=='num')throw Error('Expected mapped literals');
  literal.v="it's fine";
  negative.v=-8;
  expect(patchSource(source,doc.parsed.prog!,pack('python')).text)
    .toBe("print('it\\'s fine') # 'one'\r\nprint(-8 + 7)\r\n");
});

it('matches linear span lookup for nested, unordered and empty boundaries',()=>{
  const values=Array.from({length:300},(_,i)=>{
    const start=i*17%100;
    return {start,end:start+i%13,byteStart:start,byteEnd:start+i%13};
  });
  const at=spanLookup(values,v=>v);
  for(let i=-1;i<=115;i++){
    expect(at(i)).toEqual(values.filter(v=>v.byteStart<=i&&i<v.byteEnd));
  }
});

it('bounds editor guidance while retaining source positions and total fact count',()=>{
  const source='#include <stddef.h>\n'.repeat(110);
  const doc=sourceIR(source,pack('c'));
  const result=semanticNotes(doc.facts);
  expect(result.total).toBe(110);
  expect(result.notes).toHaveLength(100);
  const note=result.notes[99];
  expect(source.slice(note.start,note.end).trim()).toBe('#include <stddef.h>');
  expect(note.message).toContain('stddef.h');
});
