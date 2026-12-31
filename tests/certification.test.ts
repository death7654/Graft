import {beforeAll,it,expect} from 'vitest';
import {readFile} from 'node:fs/promises';
import features from './features.golden.json';
import structural from './structural.golden.json';
import {BUILTIN} from '../src/languages/builtin';
import {loadSyntax} from '../src/languages/syntaxAssets';
import {grammarKind} from '../src/languages/syntax';
import {setCustomIndex} from '../src/languages/customInfo';
import {certifyPack} from '../src/languages/certification';
import {suggest} from '../src/languages/complete';
import {tokenize} from '../src/languages/highlight';
import {parseCode} from '../src/languages/dynamic';
import {generate} from '../src/languages/generator';

beforeAll(async()=>{
  await loadSyntax(url=>readFile(url.replace(/^\//,'')));
  setCustomIndex(BUILTIN);
},30000);
it('keeps the fixture inventories synchronized with built-ins',()=>{
  const ids=BUILTIN.map(p=>p.id).sort();
  expect(Object.keys(features).sort()).toEqual(ids);
  expect(Object.keys(structural).sort()).toEqual(ids);
});
for(const pack of BUILTIN)it('certifies '+pack.id+' against its declared features and executable core',async()=>{
  const id=pack.id as keyof typeof features;
  const result=await certifyPack(pack,features[id].source,structural[id].source);
  if(!process.env.GRAFT_REQUIRE_GRAMMARS&&!['tree-sitter','compiler'].includes(grammarKind(pack))){
    expect(result.passed).toBe(false);
    return;
  }
  expect(result.issues).toEqual([]);
  expect(result.roundTrips).toHaveLength(3);
  const {simulator,native,unclassified}=result.definitions;
  expect(simulator.length+native.length+unclassified.length).toBe(pack.customBlocks?.length);
});
it.each([['ruby','defined?'],['rust','macro_rules!']])('preserves punctuation during %s completion',(id,word)=>{
  const pack=BUILTIN.find(p=>p.id===id)!;
  expect(tokenize(word,pack)).toEqual([{text:word,cls:'tk-k'}]);
  expect(tokenize('long'+word,pack).some(t=>t.cls==='tk-k')).toBe(false);
  const text=word+'()';
  const completion=suggest(text,word.length-2,pack,true);
  const choice=completion.items.find(item=>item.insert===word);
  expect(choice).toBeDefined();
  expect(text.slice(0,completion.start)+choice!.insert+text.slice(completion.end)).toBe(text);
});
it('distinguishes TypeScript assertions and satisfies checks',()=>{
  const p=BUILTIN.find(p=>p.id==='typescript')!;
  const {report}=parseCode('const a = x as string; const b = <number>y; const c = 2 satisfies number;',p,undefined,undefined,{path:'unit.ts'});
  expect(report.present_counts).toMatchObject({type_assertion:2,satisfies:1});
});
it('keeps user labels and emits a single Lua continue target after round trips',()=>{
  const lua=BUILTIN.find(p=>p.id==='lua')!;
  const parse=(label:string)=>parseCode('for i = 1, 2 do\n    print(42)\n::'+label+':: end',lua).prog!;
  const render=(label:string)=>generate(parse(label),lua).lines.map(l=>l.text).join('\n');
  expect(render('graft_continue').match(/::graft_continue::/g)).toHaveLength(1);
  expect(render('user_target')).toContain('::user_target::');
});
