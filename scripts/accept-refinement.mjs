import {preview} from 'vite';
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';

const server=await preview({configFile:false,preview:{host:'127.0.0.1',port:0,open:false}});
let browser;
try{
  browser=await chromium.launch({channel:process.env.GRAFT_BROWSER??'chrome'});
  const page=await browser.newPage({viewport:{width:1440,height:940}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const base=server.resolvedUrls.local[0];
  await page.route('**/seed.html',r=>r.fulfill({contentType:'text/html',body:'<title>Local fixture</title>'}));
  await page.goto(base+'seed.html');
  await page.evaluate(()=>new Promise((resolve,reject)=>{
    const request=indexedDB.open('graft-drafts',1);
    request.onupgradeneeded=()=>{for(const name of ['files','other','meta'])request.result.createObjectStore(name);};
    request.onsuccess=()=>{
      const db=request.result,tx=db.transaction(['files','meta'],'readwrite');
      tx.objectStore('meta').put({active:0,language:'python',mode:'import',name:'scale'},'current');
      for(let i=0;i<5000;i++){
        const program=Array.from({length:i?1:120},(_,j)=>({kind:'set',id:'s'+i+'_'+j,name:'x'+j,value:{k:'num',v:j}}));
        tx.objectStore('files').put({name:'unit'+i,program},i);
      }
      tx.oncomplete=()=>{db.close();resolve();};
      tx.onabort=()=>reject(tx.error);
    };
  }));
  const session=await page.context().newCDPSession(page);
  await session.send('Emulation.setCPUThrottlingRate',{rate:2});
  await page.goto(base);
  await page.waitForFunction(()=>document.querySelectorAll('.blockly-host .blocklyBlockCanvas .blocklyDraggable').length>=120);
  assert.equal(await page.getByLabel('File name',{exact:true}).inputValue(),'unit0');
  console.log('5000 files, 120 active statements, 2x CPU slowdown, startup including hold ms',await page.evaluate(()=>performance.now()));
  await page.context().setOffline(true);
  await page.locator('.menubar').getByRole('button',{name:'Help',exact:true}).click();
  await page.getByRole('menuitem',{name:'Feedback and updates'}).click();
  await page.getByLabel('Your report').fill('token secret');
  const dialog=page.getByRole('dialog',{name:'Feedback and updates'});
  assert.match(await dialog.locator('pre').innerText(),/credential removed/);
  await dialog.getByRole('button',{name:'Close'}).click();
  assert.deepEqual(errors,[]);
  console.log('PASS offline report preview');
}finally{
  await browser?.close();
  server.httpServer.close();
}
