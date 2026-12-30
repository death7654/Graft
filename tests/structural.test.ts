import cases from './features.golden.json';
import {beforeAll,expect,it} from 'vitest';
import {readFile} from 'node:fs/promises';
import {BUILTIN} from '../src/languages/builtin';
import {blockRegistry,LanguageRegistry,roleName,SCHEMA_VERSION,type BlockPresenceReport,type StructuralBlock} from '../src/languages/contracts';
import {loadSyntax} from '../src/languages/syntaxAssets';
import {grammarKinds,grammarKind} from '../src/languages/syntax';
import {parseCode} from '../src/languages/parser';
import {generate} from '../src/languages/generator';
import {resolveReferences} from '../src/languages/references';
import {ImportCache} from '../src/languages/importCache';
import golden from './structural.golden.json';
import {validateBlockReport} from '../src/services/tauriBridge';

const pack=(id:string)=>BUILTIN.find(p=>p.id===id)!;
beforeAll(()=>loadSyntax(url=>readFile(url.replace(/^\//,''))),30000);
function invariant(r:BlockPresenceReport){
  const all=new Set<string>(),threads=new Set<string>();
  for(const [i,blocks] of [r.main_blocks,...r.udf_block_threads.map(t=>t.blocks)].entries()){
    const local=new Set<string>();
    const thread=blocks[0].thread_id;
    expect(threads.has(thread)).toBe(false);
    threads.add(thread);
    expect(blocks[0].parent_id).toBeUndefined();
    for(const [j,b] of blocks.entries()){
      expect(b.thread_kind).toBe(i?'UdfThread':'MainThread');
      expect(b.thread_id).toBe(thread);
      expect(b.role==='UserDefinedFunction').toBe(i>0&&j===0);
      expect(all.has(b.symbol_id)).toBe(false);
      if(b.parent_id)expect(local.has(b.parent_id)).toBe(true);
      all.add(b.symbol_id);local.add(b.symbol_id);
    }
  }
  expect(r).not.toHaveProperty('edges');
}
it('registers exactly one current contract per language and validates every bound node kind',async()=>{
  expect(blockRegistry.all().map(m=>m.language_id).sort()).toEqual(BUILTIN.map(p=>p.id).sort());
  for(const m of blockRegistry.all()){
    expect(m.schema_version).toBe(SCHEMA_VERSION);
    expect(m.udf_isolation).toBe('Disconnected');
    expect(m.required_blocks.length).toBeGreaterThan(0);
    expect(m.custom_block_specs.length).toBeGreaterThan(0);
    const names=m.language_id==='typescript'?new Set(Object.keys((await import('typescript')).SyntaxKind)):grammarKinds(m.grammar);
    if(!names&&!process.env.GRAFT_REQUIRE_GRAMMARS)continue;
    for(const s of [...m.required_blocks,...m.custom_block_specs,...m.feature_specs,{node_kinds:m.call_kinds}]){
      expect(s.node_kinds.length).toBeGreaterThan(0);
      for(const node of s.node_kinds)expect(names?.has(node),m.language_id+' '+node).toBe(true);
    }
    expect(()=>blockRegistry.register(m)).toThrow('duplicate');
  }
});
it('rejects stale manifests and ordinary calls disguised as custom blocks',()=>{
  const py=blockRegistry.get('python')!;
  expect(()=>new LanguageRegistry().register({...py,schema_version:0})).toThrow();
  for(const node of ['call','for_statement','while_statement','identifier']){
    expect(()=>new LanguageRegistry().register({...py,custom_block_specs:[{role:{CustomBlock:'special'},node_kinds:[node],min_count:0}]})).toThrow();
  }
});
for(const [id,fixture] of Object.entries(golden)){
  it(id+' emits only the expected structural blocks',()=>{
    const p=pack(id);
    const {report}=parseCode(fixture.source,p,undefined,undefined,{path:'src/./main.'+p.fileExtension,strict_manifest:true});
    if(!['compiler','tree-sitter'].includes(grammarKind(p))&&!process.env.GRAFT_REQUIRE_GRAMMARS){
      expect(report.tier).toBe('FallbackLexical');expect(report.diagnostics.length).toBeGreaterThan(0);return;
    }
    const roles=(blocks:StructuralBlock[])=>blocks.map(b=>roleName(b.role));
    expect(report.missing_required,report.diagnostics.join(' ')).toEqual([]);
    expect(roles(report.main_blocks)).toEqual(fixture.main);
    expect(report.udf_block_threads.map(t=>roles(t.blocks))).toEqual(fixture.udf);
    expect(report.custom_blocks_found.length).toBeGreaterThan(0);
    invariant(report);
  });
  it(id+' reports empty and malformed units in strict mode',()=>{
    for(const source of ['  \n','((((']){
      const r=parseCode(source,pack(id),undefined,undefined,{strict_manifest:true});
      expect(r.report.missing_required).toContain('ModuleScope');
      expect(r.report.main_blocks[0].role).toBe('UnclassifiedRegion');
      expect(r.error?.msg).toContain('strict_manifest');
    }
  });
}
it('keeps enumerate a call inside ordinary editable control flow',()=>{
  const p=pack('python');
  expect(p.customBlocks?.some(b=>b.id==='enumerate')).toBe(false);
  for(const name of ['_','i, x']){
    const source='for '+name+' in enumerate(xs):\n    print(1)';
    const {prog,report}=parseCode(source,p);
    expect(prog?.[0]).toMatchObject({kind:'for',iterable:true,to:{k:'call',name:'enumerate'}});
    expect(generate(prog!,p).lines.map(l=>l.text).join('\n')).toContain('in enumerate(xs):');
    expect(report.custom_blocks_found).toEqual([]);
    expect(resolveReferences([report])).toContainEqual(expect.objectContaining({name:'enumerate',resolution:'stdlib'}));
  }
});
it('isolates nested UDFs and converts UTF-16 offsets to UTF-8 without losing CRLF',()=>{
  const prefix='# \u{1f334}\r\n';
  const text=prefix+'def f():\r\n    def g():\r\n        return 1\r\n    return g()\r\nf()\r\n';
  const {report}=parseCode(text,pack('python'),undefined,undefined,{path:'a\\b/../test.py'});
  invariant(report);
  expect(report.normalized_path).toBe('a/test.py');
  expect(report.udf_block_threads).toHaveLength(2);
  expect(report.udf_block_threads[0].blocks[0].span.start).toEqual({byte:Buffer.byteLength(prefix),line:2,column:1});
});
it('reuses unchanged reports, invalidates stale versions and resolves explicit imports without graph links',async()=>{
  const p=pack('python'),read=new ImportCache().reader([p]);
  const f={path:'src/util.py',text:'def f():\n    return 1',mtime:1};
  const a=read(f,p);
  expect(read(f,p)).toBe(a);
  a.report.schema_version=1;
  await expect(validateBlockReport(a.report)).rejects.toThrow('Stale');
  const current=read(f,p);
  expect(current.report.schema_version).toBe(SCHEMA_VERSION);
  const b=read({path:'src/app.py',text:'from util import f\nf()\nmissing()'},p);
  expect(resolveReferences([current.report,b.report]).map(x=>x.resolution)).toEqual(['imported','missing']);
  const edited=read({...f,text:f.text.replace('f()', 'g()'),mtime:2},p);
  expect(resolveReferences([edited.report,b.report]).map(x=>x.resolution)).toEqual(['missing','missing']);
});

for(const [id,spec] of Object.entries(cases)){
  it(id+' partitions feature-rich source into structural threads',()=>{
    const p=pack(id);
    const {report:r}=parseCode(spec.source,p,undefined,undefined,{path:id==='typescript'?'view.tsx':'unit.'+p.fileExtension,strict_manifest:true});
    if(r.tier==='FallbackLexical'&&!process.env.GRAFT_REQUIRE_GRAMMARS)return;
    expect(r.missing_required,r.diagnostics.join(' ')).toEqual([]);
    invariant(r);
    const blocks=[r.main_blocks,...r.udf_block_threads.map(t=>t.blocks)];
    const features=new Set(blocks.flatMap(list=>list.flatMap(b=>b.features.map(f=>f.id))));
    expect({main:blocks[0].map(b=>roleName(b.role)),udf:blocks.slice(1).map(list=>list.map(b=>roleName(b.role))),
      missing:spec.features.filter(f=>!features.has(f))}).toEqual({main:spec.main,udf:spec.udf,missing:[]});
    for(const list of blocks)for(const b of list)for(const f of b.features){
      expect(f.span.start.byte).toBeGreaterThanOrEqual(b.span.start.byte);
      expect(f.span.end.byte).toBeLessThanOrEqual(b.span.end.byte);
    }
    if(id==='rust')expect(r.present_counts.move_risk).toBe(1);
  });
}
it('separates safe nested Vec access from move risks',()=>{
  const {report:r}=parseCode('macro_rules! ok { () => { Ok(()) } } fn f(rows:&Vec<Vec<String>>) -> Result<(),()> { let row=&rows[0]; let n=rows[0].len(); ok!() }',pack('rust'));
  if(r.tier==='FallbackLexical'&&!process.env.GRAFT_REQUIRE_GRAMMARS)return;
  expect(r.present_counts).toMatchObject({macro:1,vector:1,nested_vector:1,result:1,move_risk:0});
});
it('recognizes kernel attributes and raw memory forms',()=>{
  const {report:r}=parseCode('[[sycl::kernel]] void compute(int *a){delete[] a;}',pack('cpp'));
  if(r.tier==='FallbackLexical'&&!process.env.GRAFT_REQUIRE_GRAMMARS)return;
  expect(r.present_counts).toMatchObject({kernel:1,pointer:1,deallocation:1});
});
it('indexes imports from grammar nodes only',()=>{
  const {report:r}=parseCode('s = \"\"\"\nfrom fake import run\n\"\"\"\nimport util as u\nu.run()',pack('python'));
  if(r.tier==='FallbackLexical'&&!process.env.GRAFT_REQUIRE_GRAMMARS)return;
  expect(r.imports).toEqual([{local:'u',remote:'*',source:'util'}]);
  const other=parseCode('def run(): pass',pack('python'),undefined,undefined,{path:'util.py'}).report;
  expect(resolveReferences([r,other])).toContainEqual(expect.objectContaining({name:'u.run',resolution:'imported'}));
});
