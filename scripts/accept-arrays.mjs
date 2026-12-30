import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {createServer} from 'vite';

// Serve a disposable workspace on loopback. Never load a user's saved project.
const server=await createServer({
  server:{host:'127.0.0.1',port:0,strictPort:false,open:false},
  plugins:[{name:'array-acceptance',configureServer(vite){
    vite.middlewares.use('/arrays.html',async(_req,res,next)=>{
      try{
        const html=await vite.transformIndexHtml('/arrays.html',`
          <div class="app" style="height:90vh" id="fixture"></div>
          <style>#fixture .blockly-wrap{height:85vh;width:95vw}</style>
          <script type="module">
          import React from 'react';
          import {createRoot} from 'react-dom/client';
          import '/src/styles.css';
          import '/src/studio.css';
          import '/src/workspace.css';
          import {BlocklyPane} from '/src/components/blockly/BlocklyPane';
          import {BUILTIN} from '/src/languages/builtin';
          import {setCustomIndex,simLookup} from '/src/languages/customInfo';
          import {runProgram} from '/src/engine/interpreter';
          import {renderRows} from '/src/languages/nestedArray';
          setCustomIndex(BUILTIN);
          const lang=BUILTIN.find(p=>p.id==='rust');
          const program=items=>[
            {kind:'custom',id:'matrix',block:'rust.nested_array',fields:{name:'grid',items},inputs:{},bodies:{}},
            {kind:'print',id:'read',value:{k:'idx',a:{k:'idx',a:{k:'var',n:'grid'},b:{k:'num',v:0}},b:{k:'num',v:0}}}
          ];
          const output=p=>runProgram(p,400,simLookup,[],false,undefined,undefined,lang.collections).at(-1)?.output[0];
          createRoot(document.getElementById('fixture')).render(React.createElement(BlocklyPane,{
            lang,packs:BUILTIN,dark:false,load:{n:1,prog:program('[[1,2],[3,4]]')},
            onProgram:p=>{if(p.length===2)window.result=output(p)}
          }));
          window.measure=()=>{
            const items=JSON.stringify(Array.from({length:100},()=>Array(190).fill(7)));
            const median=fn=>{
              const times=[];
              for(let i=0;i<11;i++){
                const start=performance.now();
                fn();
                times.push(performance.now()-start);
              }
              return times.sort((a,b)=>a-b)[5];
            };
            return {
              generateMs:median(()=>renderRows('rust','grid',items)),
              simulateMs:median(()=>{if(output(program(items))!=='7')throw Error('Invalid cell')})
            };
          };
          </script>`);
        res.setHeader('Content-Type','text/html');
        res.end(html);
      }catch(e){next(e)}
    });
  }}]
});
let browser;
try{
  await server.listen();
  browser=await chromium.launch({channel:process.env.GRAFT_BROWSER || 'chrome'});
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  const errors=[];
  page.on('pageerror',e=>{errors.push(e.message); console.error(e.message)});
  page.setDefaultTimeout(12000);
  await page.goto(server.resolvedUrls.local[0]+'arrays.html');
  await page.waitForFunction(()=>window.result==='1');
  const field=page.locator('.blocklyWorkspace .blocklyEditableText').filter({hasText:'[[1,2]'}).first();
  const editor=page.getByRole('dialog',{name:'Edit nested array'});
  await field.click();
  await editor.getByRole('textbox').first().fill('42');
  await page.keyboard.press('Escape');
  await editor.waitFor({state:'hidden'});
  await field.click();
  assert.equal(await editor.getByRole('textbox').first().inputValue(),'1');
  await editor.getByRole('textbox').first().fill('42');
  await editor.getByRole('button',{name:'Apply changes'}).click();
  await page.waitForFunction(()=>window.result==='42');
  for(const [name,value] of [['Undo','1'],['Redo','42']]){
    await page.getByRole('button',{name,exact:true}).click();
    await page.waitForFunction(v=>window.result===v,value);
  }
  console.log('Rendered edit, cancel, simulate, undo and redo passed');
  console.log('19,000 integers, median of 11 runs',await page.evaluate(()=>window.measure()));
  assert.deepEqual(errors,[]);
}finally{
  await browser?.close();
  await server.close();
}
