// Exercise Graft's own working tree without changing any user source files.
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {readdir,lstat,readFile,mkdir,mkdtemp,writeFile,rm} from 'node:fs/promises';
import {dirname,join,resolve,relative,isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';

const root=fileURLToPath(new URL('../',import.meta.url));
const target='src/services/projectHistory.ts';
const paths=execFileSync('git',['ls-files','-z','--cached','--others','--exclude-standard'],{
  cwd:root,encoding:'utf8'
}).split('\0').filter(Boolean);
// Locally generated grammars are ignored by git. Include them in release
// acceptance so the edited copy cannot quietly ship with fewer languages.
if(process.env.GRAFT_REQUIRE_GRAMMARS==='1'){
  for(const id of ['java','ruby','csharp','r']){
    const path='src/languages/modules/'+id+'/parser.local/'+id+'.wasm';
    if(!paths.includes(path))paths.push(path);
  }
}
const server=await createServer({root,configFile:false,envDir:false,appType:'custom',
  server:{middlewareMode:true,hmr:false,watch:null},optimizeDeps:{noDiscovery:true}});
const load=name=>server.ssrLoadModule('/src/'+name+'.ts');
const snapshot=new Map();
const exported=new Map();
try{
  const {BUILTIN}=await load('languages/builtin');
  const {loadSyntax}=await load('languages/syntaxAssets');
  const {setCustomIndex}=await load('languages/customInfo');
  const {importInBatches,readable,languageIndex}=await load('languages/importProject');
  const {readSourceBytes}=await load('services/sourceBytes');
  const {reviewSource}=await load('languages/patch');
  const {reviewArchive}=await load('services/reviewArchive');
  await loadSyntax(url=>readFile(join(root,url.replace(/^\//,''))));
  setCustomIndex(BUILTIN);
  const index=languageIndex(BUILTIN),picked=[];
  for(const path of paths){
    const input=join(root,path);
    const info=await lstat(input);
    assert(info.isFile(),'Expected a regular file '+path);
    const bytes=await readFile(input);
    snapshot.set(path,bytes);
    if(readable(path,bytes.length,index))
      picked.push({path:'Graft/'+path,...readSourceBytes(Uint8Array.from(bytes).buffer)});
  }
  const project=await importInBatches(picked,BUILTIN);
  assert(project);
  const counts=items=>items.reduce((out,key)=>{out[key]=(out[key]??0)+1;return out;},Object.create(null));
  const reports=counts(project.reports.map(r=>r.language_id));
  console.log({files:snapshot.size,imported:picked.length,blocks:project.files.length,
    attachments:project.other.length,reports,references:counts(project.references.map(r=>r.resolution))});
  assert(reports.rust&&reports.typescript);
  const active=project.files.findIndex(f=>f.original?.path==='Graft/'+target);
  assert(active>=0,'Could not import '+target);
  const file=project.files[active];
  const matches=file.program.filter(s=>s.kind==='set'&&s.name==='maxSteps');
  assert.equal(matches.length,1,'Expected a single editable maxSteps assignment');
  const value=matches[0].value;
  assert.equal(value.k,'num');
  const before=value.v;
  value.v++;
  const ts=index.get('ts');
  const {generate}=await load('languages/generator');
  const generated=generate(file.program,ts).lines;
  assert(generated.some(row=>row.text==='const maxSteps = '+value.v+';'));
  const plan=reviewSource(file.original,file.program,ts,ts,generated);
  assert(!plan.generated,'Source review declined the edit');
  assert.equal(plan.patches.length,1);
  assert.equal(plan.patches[0].original,String(before));
  const wanted=snapshot.get(target).toString('utf8').replace('const maxSteps='+before+';','const maxSteps='+value.v+';');
  assert.equal(plan.text,wanted);
  const zip=Buffer.from(await reviewArchive(project.files,project.other,active,plan).arrayBuffer());
  let offset=0;
  while(zip.readUInt32LE(offset)===0x04034b50){
    assert.equal(zip.readUInt16LE(offset+8),0);
    const size=zip.readUInt32LE(offset+18),length=zip.readUInt16LE(offset+26);
    const path=zip.toString('utf8',offset+30,offset+30+length);
    offset+=30+length+zip.readUInt16LE(offset+28);
    assert(snapshot.has(path)&&!exported.has(path),'Unexpected ZIP entry '+path);
    const bytes=zip.subarray(offset,offset+size);
    assert(bytes.equals(path===target?Buffer.from(wanted):snapshot.get(path)),'Byte mismatch '+path);
    exported.set(path,bytes);
    offset+=size;
  }
  assert.equal(zip.readUInt32LE(offset),0x02014b50);
  assert.equal(exported.size,picked.length);
  for(const item of picked)assert(exported.has(item.path.slice('Graft/'.length)),item.path);
  console.log('Reviewed',target,before,'->',value.v,'ZIP entries',exported.size);
}finally{await server.close();}

// Keep the copy below the repo so the build resolves its installed dependencies.
const copy=await mkdtemp(join(root,'graft-acceptance-'));
try{
  for(const [path,original] of snapshot){
    const dest=resolve(copy,path),rel=relative(copy,dest);
    assert(rel&&!rel.startsWith('..')&&!isAbsolute(rel));
    await mkdir(dirname(dest),{recursive:true});
    await writeFile(dest,exported.get(path)??original,{flag:'wx'});
  }
  // Keep grammar URLs inside Vite's root. Parent imports become /@fs/
  // URLs that cannot be opened relative to the isolated test process.
  for(const pkg of ['tree-sitter-c','tree-sitter-cpp','tree-sitter-javascript',
    'tree-sitter-python','tree-sitter-rust','@tree-sitter-grammars/tree-sitter-lua']){
    const folder=join('node_modules',pkg);
    await mkdir(join(copy,folder),{recursive:true});
    for(const name of await readdir(join(root,folder))){
      if(name==='package.json'||name.endsWith('.wasm'))
        await writeFile(join(copy,folder,name),await readFile(join(root,folder,name)),{flag:'wx'});
    }
  }
  // Use the same local TypeScript and Vite entry points as npm run build.
  for(const tool of ['typescript/bin/tsc','vite/bin/vite.js']){
    execFileSync(process.execPath,[join(root,'node_modules',tool),...(tool.startsWith('vite')?['build']:[])],
      {cwd:copy,stdio:'inherit'});
  }
  if(process.env.GRAFT_CHECK_CSP==='1'){
    const {chromium}=await import('playwright-core');
    const {preview}=await import('vite');
    const csp=JSON.parse(await readFile(join(root,'src-tauri/tauri.conf.json'),'utf8')).app.security.csp;
    const host=await preview({root:copy,configFile:false,preview:{host:'127.0.0.1',port:0,open:false,headers:{'Content-Security-Policy':csp}}});
    let browser;
    try{
      browser=await chromium.launch({channel:process.env.GRAFT_BROWSER??'chrome'});
      const page=await browser.newPage();
      const failures=[];
      page.on('pageerror',error=>failures.push(error.message));
      await page.addInitScript(()=>{
        window.violations=[];
        document.addEventListener('securitypolicyviolation',event=>window.violations.push([event.effectiveDirective,event.blockedURI]));
      });
      await page.goto(host.resolvedUrls.local[0]);
      await page.locator('.blockly-host .blocklySvg').first().waitFor({timeout:15000});
      await page.getByRole('button',{name:'Code',exact:true}).first().click();
      await page.locator('.ed-input').first().waitFor();
      assert.deepEqual(await page.evaluate(()=>window.violations),[]);
      assert.deepEqual(failures,[]);
      console.log('PASS production CSP in Chrome');
    }finally{await browser?.close();host.httpServer.close();}
  }
  if(process.env.GRAFT_COPY_TESTS==='1'){
    const runner=join(root,'node_modules/vitest/vitest.mjs');
    const report=join(copy,'mutation.json');
    // Increasing the history bound intentionally violates the release contract.
    // Require both independent checks to catch it, and reject unrelated failures.
    const result=spawnSync(process.execPath,[runner,'run','tests/projectHistory.test.ts',
      '--reporter=json','--outputFile='+report],{cwd:copy,stdio:'inherit'});
    assert.equal(result.status,1);
    const data=JSON.parse(await readFile(report,'utf8'));
    const caught=data.testResults.flatMap(t=>t.assertionResults.filter(a=>a.status==='failed').map(a=>a.title));
    assert.deepEqual(caught.sort(),[
      'discards damaged, incompatible or stale journals without changing the files',
      'keeps rejected edits out of history and bounds retained steps'
    ]);
    console.log('PASS history mutation detected by both boundary tests');
    assert((await readFile(join(copy,target))).equals(exported.get(target)));
    await writeFile(join(copy,target),snapshot.get(target));
    execFileSync(process.execPath,[runner,'run'],{cwd:copy,stdio:'inherit'});
    assert((await readFile(join(copy,target))).equals(snapshot.get(target)));
    await writeFile(join(copy,target),exported.get(target));
  }
  for(const [path,original] of snapshot){
    assert((await readFile(join(copy,path))).equals(path===target?exported.get(path):original),'Build changed '+path);
    assert((await readFile(join(root,path))).equals(original),'Working file changed '+path);
  }
  console.log('PASS isolated frontend build;',snapshot.size-1,'unchanged files;',snapshot.size-exported.size,'copied outside ZIP');
}finally{
  if(dirname(copy)===resolve(root)&&relative(root,copy).startsWith('graft-acceptance-'))
    await rm(copy,{recursive:true,force:true,maxRetries:3});
}
