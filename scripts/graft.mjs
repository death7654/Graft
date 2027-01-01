import { createServer } from 'vite';
import {revision,analyzeFolder} from './repository.mjs';
import { readFile,writeFile,stat } from 'node:fs/promises';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
const usage='graft bundle starter|seal|verify [input] [output] | certify [language] | coverage [language] | matrix [language] | blocks source [--strict-manifest] | syntax source [pack.json] | outline source | lsp | dap | bench | index folder database | find database symbol | languages | validate pack.json | analyze source-or-folder | diff source [revision] [report.html] | convert source target [output] | api module-or-header [output.json]';
const [command,input,target,output]=process.argv.slice(2);

async function main(server) {
  const load=path=>server.ssrLoadModule('/src/'+path+'.ts');
  const {BUILTIN}=await load('languages/builtin');
  const {setCustomIndex}=await load('languages/customInfo');
  const {SyntaxSession}=await load('languages/syntax');
  const {capabilities,libraryApi,extendPack}=await load('languages/sdk');
  const {validatePack}=await load('languages/pack');
  const {parseCode}=await load('languages/dynamic');
  const {generate}=await load('languages/generator');
  const {analyzeComplexity}=await load('analysis/complexity');
  const {resolveCalls}=await load('analysis/calls');
  const {symbolIndex,occurrences}=await load('analysis/symbols');
  const {scratchProject,scratchZip}=await load('services/scratch');
  const {readScratch}=await load('services/readScratch');
  const json=v=>JSON.stringify(v,null,2)+'\n';
  const save=(path,data)=>path ? writeFile(path,data,{flag:'wx'}) : process.stdout.write(data);
  if (command==='find') {
    const {findSymbol}=await import('./index.mjs');
    return save(null,json(findSymbol(input,target)));
  }
  if (command==='validate') {
    const result=validatePack(JSON.parse(await readFile(input,'utf8')));
    if (result.errors.length) process.exitCode=1;
    return save(null,json({errors:result.errors,warnings:result.warnings}));
  }
  if(command==='outline'){
    if(!input||(await stat(input)).size>8*1024*1024)throw Error('Choose a UTF-8 file up to 8 MiB.');
    const {sourceRegions}=await load('languages/regions');
    const {decodeSource}=await load('services/tauriBridge');
    return save(null,json(sourceRegions(decodeSource(await readFile(input)))));
  }
  const {loadSyntax}=await load('languages/syntaxAssets');
  const readAsset=url=>readFile(root+url.replace(/^\//,''));
  if(command==='syntax'){
    if(!input)throw Error(usage);
    const {syntaxOf,checkSyntax,grammarKind,hasGrammar}=await load('languages/syntax');
    const {languageIndex}=await load('languages/importProject');
    const {decodeSource}=await load('services/tauriBridge');
    const custom=target&&validatePack(JSON.parse(await readFile(target,'utf8')));
    if(custom?.errors?.length)throw Error(custom.errors.join('\n'));
    const pack=custom?.pack??languageIndex(BUILTIN).get(extname(input).slice(1).toLowerCase());
    if(!pack)throw Error('Unknown extension. Specify a language pack JSON file.');
    const spec=syntaxOf(pack);
    if(spec)await loadSyntax(readAsset,new Set([spec.grammar]));
    if(!hasGrammar(pack))throw Error('No grammar available for '+pack.id);
    const source=decodeSource(await readFile(input)).replace(/^\uFEFF/,'');
    const diagnostics=checkSyntax(source,spec);
    if(diagnostics.length)process.exitCode=1;
    return save(null,json({language:pack.id,grammar:spec.grammar,checker:grammarKind(pack),diagnostics}));
  }
  await loadSyntax(readAsset);
  setCustomIndex(BUILTIN);
  if(command==='bundle'){
    const {starter,seal,verifyBundle,appVersion}=await load('languages/bundle');
    const {readPackFile}=await load('languages/packLimits');
    if(input==='starter'){
      const sample=await starter();
      await verifyBundle(json(sample));
      return save(target??null,json(sample));
    }
    if(!target||!['seal','verify'].includes(input))throw Error(usage);
    const text=await readFile(target,'utf8');
    const source=input==='seal'?json(await seal(readPackFile(text).value)):text;
    const {bundle,warnings}=await verifyBundle(source);
    if(input==='seal')return save(output??null,source);
    return save(null,json({id:bundle.id,release:bundle.release,appVersion,sha256:bundle.sha256,fixtures:bundle.fixtures.length,warnings}));
  }
  if(command==='certify'||command==='coverage'||command==='matrix'){
    const {certifyPack}=await load('languages/certification');
    const coverage=command!=='certify'?(await load('languages/coverageReport')).coverageReport:null;
    const gold=async name=>JSON.parse(await readFile(root+'tests/'+name+'.golden.json','utf8'));
    const features=await gold('features'),structural=await gold('structural');
    const reports=[];
    for(const pack of BUILTIN.filter(p=>!input||p.id===input)){
      const rich=features[pack.id].source,structure=structural[pack.id].source;
      reports.push(coverage?await coverage(pack,BUILTIN,rich,structure):await certifyPack(pack,rich,structure));
    }
    if(!reports.length)throw Error('Unknown built-in language '+input);
    if(reports.some(r=>coverage?!r.certification.passed||!r.structuredEdit.passed:!r.passed))process.exitCode=1;
    if(command==='matrix'){
      const {coverageMatrix}=await load('languages/coverageReport');
      return save(null,coverageMatrix(reports));
    }
    return save(null,json(reports));
  }
  if (command==='languages') return save(null,json(BUILTIN.map(capabilities)));
  if(command==='bench') {
    const {benchmark}=await import('./benchmark.mjs');
    return save(null,json(benchmark(BUILTIN,parseCode,symbolIndex,await load("languages/syntax"))));
  }
  if(command==='lsp'||command==='dap') {
    const {serve}=await import('./protocol.mjs');
    const {runProgram}=await load('engine/interpreter');
    const {simLookup}=await load('languages/customInfo');
    const {suggest}=await load('languages/complete');
    const {traceTarget}=await load('analysis/trace');
    const {analyzeBlocks}=await load("analysis/semantics");
    return serve(command,{analyzeBlocks,SyntaxSession,BUILTIN,parseCode,occurrences,runProgram,simLookup,suggest,traceTarget});
  }
  if (!input) throw Error(usage);
  if(command==='index') {
    const {updateIndex}=await import('./index.mjs');
    return save(null,json(await updateIndex(input,target,{languages:BUILTIN,parse:parseCode,
      complexity:analyzeComplexity,occurrences,version:JSON.stringify([5,BUILTIN.map(l=>[capabilities(l).checker,capabilities(l).manifest])])})));
  }
  if(command==='analyze' && (await stat(input)).isDirectory()) {
    return save(null,json(await analyzeFolder(input,{languages:BUILTIN,parse:parseCode,complexity:analyzeComplexity,resolve:resolveCalls,index:symbolIndex})));
  }
  const bytes=await readFile(input);
  const ext=extname(input).slice(1).toLowerCase();
  if (command==='api') {
    const id=({py:'python',pyi:'python',js:'javascript',cjs:'javascript',ts:'typescript',h:'c',hpp:'cpp'})[ext];
    if(!id)throw Error('Unsupported library source type.');
    return save(target,json(extendPack(BUILTIN.find(l=>l.id===id),libraryApi(id,input,bytes.toString()))));
  }
  const lang=BUILTIN.find(l=>[l.fileExtension,...l.extensions??[]].some(x=>x.toLowerCase()===ext));
  const ranges=new Map();
  let program;
  if (ext==='sb3') program=await readScratch(new Blob([bytes]));
  else {
    if (!lang) throw Error('Unknown extension '+ext);
    const strict_manifest=target==='--strict-manifest';
    const parsed=parseCode(bytes.toString(),lang,ranges,undefined,{path:input,strict_manifest});
    if(command==='blocks'){
      if(strict_manifest&&(parsed.report.missing_required.length||parsed.error))process.exitCode=1;
      return save(null,json(parsed.report));
    }
    if (!parsed.prog) throw Error('Line '+parsed.error.line+' - '+parsed.error.msg);
    program=parsed.prog;
  }
  if(command==='diff') {
    if(!lang)throw Error('Choose a text source file.');
    const baseline=parseCode(revision(input,target),lang);
    if(!baseline.prog)throw Error(baseline.error.msg);
    const {compareBlocks}=await load('analysis/changes');
    const changes=compareBlocks(baseline.prog,program);
    if(!output)return save(null,json(changes));
    const {report}=await import('./report.mjs');
    return save(output,report(changes,input,target));
  }
  if (command==='analyze') {
    const index=symbolIndex([{name:input,program}]);
    const {analyzeBlocks}=await load('analysis/semantics');
    return save(null,json({checks:analyzeBlocks(program),language:lang?.id??'scratch',complexity:analyzeComplexity(program),
      calls:resolveCalls([{name:input,program}]).calls.map(({name,block,caller,status,target})=>({name,block,caller,status,definition:target?.block})),
      occurrences:Object.fromEntries(index.byName),locations:Object.fromEntries(ranges)}));
  }
  if (command!=='convert') throw Error(usage);
  if (target==='blocks') return save(output,json({format:'graft-1',language:lang?.id??'python',name:'converted',
    mode:'import',active:0,files:[{name:'main',program}],other:[]}));
  if (target==='scratch') {
    if (!output) throw Error('Specify an output .sb3 path.');
    const {project,warnings}=scratchProject(program);
    for (const warning of warnings) console.error(warning);
    return save(output,new Uint8Array(await scratchZip(project).arrayBuffer()));
  }
  const to=BUILTIN.find(l=>l.id===target);
  if (!to) throw Error(usage);
  const result=generate(program,to);
  const native=lang===to&&program.length>0&&program.every(s=>s.kind==='custom'&&s.block===to.id+'.native_unit');
  if(result.warnings.length&&!native)throw Error(result.warnings.join('\n'));
  if(native)for(const warning of result.warnings)console.error(warning);
  const source=result.lines.map(line=>line.text).join('\n')+(native?'':'\n');
  const back=parseCode(source,to);
  if (back.error) throw Error('Target parse error on line '+back.error.line+' - '+back.error.msg);
  console.error('Generated source passed the target reader. Behavioural equivalence has not been verified.');
  return save(output,source);
}
if (!command || command==='--help') console.log(usage);
else {
  const server=await createServer({logLevel:'error',root,configFile:false,envDir:false,appType:'custom',
    server:{middlewareMode:true,hmr:false,watch:null},optimizeDeps:{noDiscovery:true}});
  try { await main(server); }
  catch (e) { console.error(e.message); process.exitCode=1; }
  finally { await server.close(); }
}
