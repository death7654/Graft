import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {createServer} from 'vite';

const server=await createServer({server:{host:'127.0.0.1',port:0,strictPort:false,open:false}});
let browser;
try{
  await server.listen();
  browser=await chromium.launch({channel:process.env.GRAFT_BROWSER||'chrome'});
  const page=await browser.newPage();
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/scale.html',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><title>Scale</title>'}));
  await page.goto(server.resolvedUrls.local[0]+'scale.html');
  await page.goto(server.resolvedUrls.local[0]);
  await page.locator('.blockly-host .blocklySvg').first().waitFor();
  const startupMs=await page.evaluate(()=>performance.now());
  await page.goto(server.resolvedUrls.local[0]+'scale.html');
  const report=await page.evaluate(async()=>{
    const {SymbolSearch,indexBudget}=await import('/src/analysis/symbolSearch.ts');
    const {BUILTIN}=await import('/src/languages/builtin.ts');
    const {lowerLines}=await import('/src/languages/parser.ts');
    const {importBackground,importBudget}=await import('/src/languages/background.ts');
    const py=BUILTIN.find(p=>p.id==='python');
    const check=(ok,why)=>{if(!ok)throw Error(why);};
    const now=()=>performance.now();
    const {previewDataset}=await import('/src/services/dataset.ts');
    const {statistics}=await import('/src/services/dataLab.ts');
    const {suggest}=await import('/src/languages/complete.ts');
    const csv='value,label\n'+Array.from({length:50000},(_,i)=>i+',item'+i).join('\n');
    const dataStart=now();
    const stats=statistics(previewDataset('data.csv',csv,true,',',true),0);
    check(stats.count===50000&&stats.distinct===50000,'Dataset truncated');
    const datasetMs=now()-dataStart;
    const suggestions=[];
    for(let i=0;i<200;i++){
      const start=now();
      suggest('pri',3,py);
      suggestions.push(now()-start);
    }
    const suggestP95Ms=suggestions.sort((a,b)=>a-b)[189];
    let inputBatches=0,outputBatches=0,maxInput=0;
    const NativeWorker=window.Worker;
    window.Worker=class extends NativeWorker{
      constructor(...args){
        super(...args);
        this.addEventListener('message',({data})=>{if(data.chunk)outputBatches++;});
      }
      postMessage(data,...args){
        if(data.kind==='files'){
          inputBatches++;
          maxInput=Math.max(maxInput,data.files.length);
        }
        super.postMessage(data,...args);
      }
    };
    const picked=Array.from({length:137},(_,i)=>({path:'unit'+i+'.py',text:'x = '+i+'\nprint(x)\n'}));
    const start=now();
    const project=await importBackground(picked,BUILTIN);
    const importMs=now()-start;
    check(project?.files.length===137&&project.reports.length===137,'Incomplete import');
    check(project.reports.every(r=>r.tier==='FullTreeSitter'),'Grammar unavailable');
    check(project.files.every((file,i)=>file.program[0].value.v===i),'File order changed');
    check(maxInput<=importBudget.files&&inputBatches>=3&&outputBatches>=3,'Worker batching unavailable');
    picked[41]={...picked[41],text:'x = 999\nprint(x)\n'};
    const warm=await importBackground(picked,BUILTIN);
    check(warm.files[41].program[0].value.v===999&&project.files[41].program[0].value.v===41,'Stale import');
    window.Worker=NativeWorker;

    // Build one million independent statement nodes from Python lines.
    // Time the template reader separately from index construction and IPC.
    const files=[];
    const text=Array.from({length:1000},(_,n)=>'item_'+n+' = '+n).join('\n');
    const readStart=now();
    for(let i=0;i<1000;i++){
      const {prog}=lowerLines(text,py);
      check(prog?.length===1000,'Unexpected reader result');
      files.push({name:'unit'+i,program:prog});
      if(i%25===0)await new Promise(r=>setTimeout(r,0));
    }
    const readerMs=now()-readStart;
    const search=new SymbolSearch();
    try{
      const begin=now();
      const first=await search.search(files,'=item_999');
      const coldMs=now()-begin;
      check(first.count===1000000&&first.hits.length===41,'Incomplete index');
      const initial=search.usage;
      check(initial.worker&&initial.peakStatements<=indexBudget.statements,'Index worker budget exceeded');
      const samples=[];
      for(let i=0;i<100;i++){
        const t=now();
        const page=await search.search(files,'=item_'+(i*37%1000),24);
        samples.push(now()-t);
        check(page.hits.length===40&&page.hits[39].file===999,'Page mismatch');
      }
      samples.sort((a,b)=>a-b);
      const updated=files.slice();
      updated[507]={name:'edited',program:lowerLines('replacement = 1',py).prog};
      const editStart=now();
      const edit=await search.search(updated,'=replacement');
      const editMs=now()-editStart;
      check(edit.count===999001&&edit.hits[0].file===507,'Incremental mismatch');
      check(search.usage.batches===initial.batches+1,'Unchanged files retransmitted');
      return {datasetMs,suggestP95Ms,heapMiB:performance.memory?.usedJSHeapSize/1048576,importMs,inputBatches,outputBatches,maxInput,readerMs,coldMs,...initial,
        exactMedianMs:samples[49],exactP95Ms:samples[94],editMs};
    }finally{search.dispose();}
  });
  report.startupMs=startupMs;
  assert.deepEqual(errors,[]);
  console.log('PASS Chrome scale acceptance',JSON.stringify(report,(_,v)=>typeof v==='number'?+v.toFixed(2):v,2));
}finally{
  await browser?.close();
  await server.close();
}
