// Measure complete review plans including both parses. Verify each sample
// against independent expected source, without writing any project files.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createServer} from 'vite';

const server=await createServer({configFile:false,envDir:false,appType:'custom',
  server:{middlewareMode:true,hmr:false,watch:null},optimizeDeps:{noDiscovery:true}});
const load=name=>server.ssrLoadModule('/src/languages/'+name+'.ts');
try{
  const {BUILTIN}=await load('builtin');
  const {setCustomIndex}=await load('customInfo');
  const {loadSyntax}=await load('syntaxAssets');
  const {reviewSource}=await load('patch');
  const {parseCode}=await load('dynamic');
  const {generate}=await load('generator');
  const {reviewArchive}=await server.ssrLoadModule('/src/services/reviewArchive.ts');
  await loadSyntax(url=>readFile(url.replace(/^\//,'')),new Set(['python']));
  setCustomIndex(BUILTIN);
  const lang=BUILTIN.find(p=>p.id==='python');
  function measure(label,text,wanted,count){
    const original={path:'sample.py',text};
    const edited=parseCode(wanted,lang).prog;
    assert(edited?.length);
    const lines=generate(edited,lang).lines;
    const times=[];
    let plan;
    for(let i=0;i<6;i++){
      const start=performance.now();
      plan=reviewSource(original,edited,lang,lang,lines);
      const elapsed=performance.now()-start;
      assert(!plan.generated,plan.generated?.reason);
      assert.equal(plan.patches.length,count);
      assert(plan.text===wanted,'Source mismatch in '+label);
      if(i)times.push(elapsed);
    }
    const file={name:'sample',original,program:edited};
    assert(reviewArchive([file],[],0,plan).size>0);
    assert.throws(()=>reviewArchive([{...file,program:[]}],[],0,plan),/blocks changed/);
    assert.throws(()=>reviewArchive([{...file,original:{...original,text:text+'# external'}}],[],0,plan),/source/);
    console.log(label,count,'patches, median of five',times.sort((a,b)=>a-b)[2].toFixed(1),'ms');
  }
  const matrix=value=>'grid = [\r\n'+Array.from({length:100},(_,i)=>
    '    ['+Array(100).fill(value).join(', ')+']'+(i===99?'':',')+' # row '+i
  ).join('\r\n')+'\r\n]\r\n';
  measure('Multiline array',matrix(1),matrix(-22),10000);
  const assignments=edit=>Array.from({length:500},(_,i)=>
    'item'+i+'  = '+(edit?i+1:i)+'  # keep '+i+'\r\n'+(edit&&i===249?'print(7)\r\n':'')
  ).join('');
  measure('Edited assignments and insertion',assignments(false),assignments(true),501);
}finally{await server.close();}
