// Windows smoke test against the built Tauri binary, never the user's profile.
import {spawn} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium} from 'playwright-core';

if(process.platform!=='win32')throw Error('Requires Windows and WebView2');
const profile=await mkdtemp(join(tmpdir(),'graft-recovery-'));
const binary=resolve('src-tauri/target',process.argv.includes('--release')?'release':'debug','graft.exe');
const children=new Set();
let browser;
async function until(label,check){
  let last;
  for(let i=0;i<100;i++){
    try{const value=await check();if(value)return value;}catch(error){last=error;}
    await delay(150);
  }
  throw Error('Timed out waiting for '+label,{cause:last});
}
async function launch(){
  const previous=browser?.contexts()[0]?.pages()??[];
  const child=spawn(binary,[],{
    windowsHide:true,stdio:'inherit',env:{...process.env,GRAFT_MIN_LOADING_DURATION_MS:'0',
      WEBVIEW2_USER_DATA_FOLDER:profile,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:'--remote-debugging-address=127.0.0.1 --remote-debugging-port=0'}
  });
  children.add(child);
  child.once('exit',(code)=>{if(!child.killed)console.warn('Unexpected app exit',code);children.delete(child);});
  if(!browser)browser=await until('isolated WebView2 endpoint',async()=>{
    const port=parseInt(await readFile(join(profile,'EBWebView','DevToolsActivePort'),'utf8'),10);
    return chromium.connectOverCDP('http://127.0.0.1:'+port,{timeout:1500});
  });
  const page=await until('new Graft workspace',()=>browser.contexts()[0].pages().find(p=>
    !previous.includes(p)&&/^https?:\/\/tauri\.localhost\/(index\.html)?$/.test(p.url())));
  page.setDefaultTimeout(12000);
  await page.getByLabel('Programming language').waitFor();
  return page;
}
async function stop(){
  await browser?.close().catch(()=>{});
  browser=undefined;
  for(const child of children)child.kill();
  await until('Tauri shutdown',()=>!children.size);
  await delay(1000);
}
const editor=page=>page.getByLabel('Code editor',{exact:true});
const button=(page,name)=>page.getByRole('button',{name,exact:true});
async function apply(page,n){
  await editor(page).fill('print('+n+')');
  await button(page,'Apply to blocks').click();
  await button(page,'Revert').waitFor({state:'detached'});
}
async function persisted(page,text,deleted=false){
  return until('committed draft '+text,()=>page.evaluate(async ({expected,deleted})=>{
    const db=await new Promise((ok,fail)=>{
      const request=indexedDB.open('graft-drafts');
      request.onsuccess=()=>ok(request.result);
      request.onerror=()=>fail(request.error);
    });
    try{
      const tx=db.transaction('meta');
      const store=tx.objectStore('meta');
      const all=store.getAll();
      const keys=store.getAllKeys();
      await new Promise((ok,fail)=>{tx.oncomplete=ok;tx.onabort=fail;});
      const index=all.result.findIndex(item=>{
        if(!deleted)return item.editors?.some(edit=>edit.text===expected);
        const last=item.journal?.past?.at(-1);
        if(!last)return false;
        const edit=JSON.parse(last);
        return edit.kind==='insert'&&edit.data.editors?.some(d=>d.text===expected);
      });
      return keys.result[index];
    }finally{db.close();}
  },{expected:text,deleted}));
}
const unfinished='def restart_probe(';
const concurrent='def second_window(';
try{
  const first=await launch();
  await first.getByLabel('Programming language').selectOption('python');
  await first.getByTitle('New file',{exact:true}).click();
  const added=await first.getByLabel('File name',{exact:true}).inputValue();
  const renamed='restart_module';
  const removed='def removed_probe(';
  await first.getByLabel('File name',{exact:true}).fill(renamed);
  await editor(first).fill(removed);
  await first.getByTitle('Delete file (kept in Recent)',{exact:true}).click();
  await persisted(first,removed,true);
  await stop();
  const page=await launch();
  const action=async name=>{
    await button(page,'File').click();
    await page.getByRole('menuitem',{name,exact:true}).click();
  };
  await action('Undo project: delete file');
  await until('deleted file draft',async()=>await editor(page).inputValue()===removed);
  await action('Undo project: rename file');
  await until('original file name',async()=>await page.getByLabel('File name',{exact:true}).inputValue()===added);
  await action('Redo project: rename file');
  await action('Redo project: delete file');
  console.log('PASS project undo and redo after process restart');
  await apply(page,127);
  await apply(page,238);
  await editor(page).fill(unfinished);
  await persisted(page,unfinished);
  await stop();
  const restored=await launch();
  await until('recovered editor',async()=>await editor(restored).inputValue()===unfinished);
  await button(restored,'Revert').click();
  for(const [name,value] of [['Undo','127'],['Redo','238']]){
    await button(restored,name).click();
    await until(name,async()=>(await editor(restored).inputValue()).includes(value));
  }
  console.log('PASS process restart, unfinished Python draft, Undo and Redo');
  await editor(restored).fill(unfinished);
  await persisted(restored,unfinished);
  const second=await launch();
  await until('shared starting point',async()=>await editor(second).inputValue()===unfinished);
  await editor(second).fill(concurrent);
  await persisted(second,concurrent);
  await editor(restored).fill(unfinished+'x');
  // Either process may have advanced the revision during startup autosave.
  // Read both drafts from one profile and verify the actual owner in the UI.
  const firstSlot=await persisted(restored,unfinished+'x');
  const secondSlot=await persisted(restored,concurrent);
  const firstOwnsOriginal=firstSlot==='current';
  const copySlot=firstOwnsOriginal?secondSlot:firstSlot;
  if(![firstSlot,secondSlot].includes('current')||!copySlot.startsWith('window-'))
    throw Error('Expected one original and one isolated draft, got '+firstSlot+' and '+secondSlot);
  const original=firstOwnsOriginal?unfinished+'x':concurrent;
  const copy=firstOwnsOriginal?concurrent:unfinished+'x';
  console.log('Original draft belongs to '+(firstOwnsOriginal?'first':'second')+' process');
  await button(firstOwnsOriginal?second:restored,'Window copy').waitFor();
  await stop();
  const reopened=await launch();
  await until('original draft',async()=>await editor(reopened).inputValue()===original);
  await button(reopened,'File').click();
  await reopened.getByRole('menuitem',{name:'Window drafts'}).click();
  await reopened.getByRole('dialog').getByRole('button',{name:/^Open /}).click();
  await until('isolated copy',async()=>await editor(reopened).inputValue()===copy);
  console.log('PASS concurrent Tauri processes and Window drafts recovery after restart');
}finally{
  await stop();
  await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:300}).catch(()=>console.warn('Temporary profile still locked',profile));
}
