import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {chromium} from 'playwright-core';

const server=await createServer({logLevel:'error',server:{host:'127.0.0.1',port:0,strictPort:false,hmr:false,open:false},
  define:{'import.meta.env.VITE_MIN_LOADING_DURATION_MS':'"0"'}});
let browser;
try{
  await server.listen();
  browser=await chromium.launch({channel:process.env.GRAFT_BROWSER??'chrome'});
  const page=await browser.newPage({viewport:{width:1440,height:960}});
  const errors=[];
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
  page.setDefaultTimeout(15000);
  const base=server.resolvedUrls.local[0];
  const button=(name)=>page.getByRole('button',{name,exact:true});
  const theme=async id=>page.waitForFunction(id=>document.documentElement.dataset.theme===id,id);
  await page.addInitScript(()=>localStorage.setItem('graft-recent',JSON.stringify(
    Array.from({length:8},(_,i)=>({at:'Snapshot '+i,language:'python',program:[]})))));
  await page.goto(base);
  await page.locator('.blockly-host .blocklySvg').first().waitFor();
  await button('Recent').click();
  const snapshots=page.locator('.dropdown .snapshot-label');
  assert.equal(await snapshots.count(),5);
  assert.match(await snapshots.first().innerText(),/Snapshot 0/);
  assert.match(await snapshots.last().innerText(),/Snapshot 4/);
  await page.keyboard.press('Escape');
  await button('File').click();
  assert.equal(await snapshots.count(),0);
  await page.keyboard.press('Escape');
  await button('Open Graft home').click();
  const home=page.locator('dialog.studio-home');
  await home.getByRole('button',{name:'Workspace',exact:true}).click();
  await home.getByRole('button',{name:'Use Beginner'}).click();
  await page.locator('.app[data-experience="Beginner"]').waitFor();
  const level=page.locator('.toolbox-level');
  await level.click();
  assert.equal(await level.innerText(),'Basics');
  await level.click();
  await button('Open Graft home').click();
  await button('Tour the workspace').click();
  await page.getByRole('button',{name:/^Next →/}).click();
  await button('Pause tour').click();
  await button('Open Graft home').click();
  await button('Tour the workspace').click();
  await page.getByRole('heading',{name:'Choose how to work'}).waitFor();
  await button('Skip tour').click();
  await button('Open Graft home').click();
  await home.getByRole('button',{name:'Workspace',exact:true}).click();
  await home.getByRole('button',{name:'Restore original layout'}).click();
  await button('Open Graft home').click();
  await home.getByRole('button',{name:'Connect blocks'}).click();
  await button('Add Print').click();
  await button('Add number').click();
  await button('Connect blocks').click();
  await page.getByLabel('Your prediction',{exact:true}).fill('7');
  await button('Run blocks').click();
  await page.getByText(/Correct! You connected/).waitFor();
  await button('Continue to variables').click();
  await button('Close guide').click();
  await button('Search and insert blocks').click();
  const picker=page.getByRole('dialog',{name:'Insert a block'});
  await picker.getByLabel('Search blocks').fill('print');
  await picker.getByRole('button',{name:'Favorite Print',exact:true}).click();
  await picker.getByRole('button',{name:'Favorites',exact:true}).click();
  await picker.locator('[aria-label="Favorite Print"][aria-pressed=true]').waitFor();
  await picker.getByRole('button',{name:'Close block search'}).click();
  await button('Workspace map and block details').click();
  const overview=page.getByRole('dialog',{name:'Workspace map'});
  await overview.getByLabel('Find a stack').fill('unmatched-stack-12345');
  await overview.getByText('No matching stacks.').waitFor();
  await overview.getByRole('button',{name:'Close workspace map'}).click();
  const original=await page.getByLabel('File name',{exact:true}).inputValue();
  await button('Start tutorial').click();
  const guide=page.locator('dialog.learning-guide');
  for(const [i,n] of [2,3,6].entries()){
    if(i===1){
      await page.keyboard.press('Escape');
      await button('Resume tutorial').click();
    }
    if(i===2)await guide.getByLabel('Number of turns').selectOption('4');
    await guide.getByLabel('What number will print?').fill(String(n));
    await button('Run example').click();
    assert.match(await guide.getByRole('status').innerText(),/You got it/);
    await guide.getByRole('button',{name:i===2?/Finish/:/Next activity/}).click();
  }
  await guide.getByText('You built a score counter!').waitFor();
  await button('Close guide').click();
  assert.equal(await page.getByLabel('File name',{exact:true}).inputValue(),original);
  await page.keyboard.press('F1');
  await guide.getByLabel('Search help').fill('dataset');
  assert.deepEqual(await guide.locator('details summary').allTextContents(),['How do I explore a dataset?','How can I train a model?','How do I use a dataset?']);
  await page.keyboard.press('Escape');
  await guide.waitFor({state:'detached'});
  const menu=page.locator('.menubar .menu button');
  await menu.first().focus();
  await page.keyboard.press('ArrowDown');
  await page.locator('.dropdown').waitFor();
  assert(await page.evaluate(()=>document.activeElement.closest('[role=menu]')!==null));
  await page.keyboard.press('ArrowRight');
  assert.equal(await menu.nth(1).getAttribute('aria-expanded'),'true');
  await page.keyboard.press('Escape');
  assert(await menu.nth(1).evaluate(el=>document.activeElement===el));
  await page.evaluate(()=>{
    const overlay=document.createElement('button');
    overlay.id='overlay-probe';
    overlay.className='blocklyWidgetDiv';
    overlay.style.cssText='position:fixed;inset:0;display:block;z-index:999999;pointer-events:none';
    document.body.append(overlay);
  });
  await button('View').click();
  const appearance=page.getByRole('menuitem',{name:'Appearance',exact:true});
  assert(await appearance.evaluate(el=>{
    const r=el.getBoundingClientRect();
    const overlay=document.getElementById('overlay-probe');
    return overlay.inert&&getComputedStyle(overlay).visibility==='hidden'&&el.contains(document.elementFromPoint(r.left+10,r.top+10));
  }));
  await appearance.click();
  await page.evaluate(()=>document.getElementById('overlay-probe').remove());
  for(const [name,id] of Object.entries({Dark:'dark-plus',Light:'light-plus',Midnight:'midnight',Paper:'paper',Contrast:'contrast'})){
    await page.locator('.palette-grid').getByRole('button',{name,exact:true}).click();
    await theme(id);
    const ratio=await page.evaluate(()=>{
      const lum=rgb=>{
        const channels=rgb.match(/\d+/g).slice(0,3).map(v=>v/255).map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4);
        return channels[0]*.2126+channels[1]*.7152+channels[2]*.0722;
      };
      const css=getComputedStyle(document.body);
      const a=lum(css.color),b=lum(css.backgroundColor);
      return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
    });
    assert(ratio>=4.5,name+' body contrast '+ratio);
    console.log(name,'body contrast',ratio.toFixed(2));
  }
  await button('System').click();
  await page.emulateMedia({colorScheme:'dark'});await theme('dark-plus');
  await page.emulateMedia({colorScheme:'light'});await theme('light-plus');
  await button('Paper').click();await theme('paper');
  const sliders=page.locator('.appearance input[type=range]');
  for(const slider of [sliders.first(),sliders.last()])await slider.press('ArrowRight');
  await page.getByLabel('Reduce motion').check();
  await page.getByLabel('Compact navigation').check();
  await page.getByRole('separator',{name:'Resize side panel'}).press('ArrowRight');
  await page.waitForFunction(()=>document.querySelector('.sidebar')?.offsetWidth===294);
  await page.locator('.divider').press('ArrowLeft');
  await page.keyboard.press('Control+Shift+f');
  await page.locator('.navbar').waitFor({state:'hidden'});
  await button('Exit focus mode').click();
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('graft-layout-v1')||'{}').width===294);
  await page.reload();
  await page.locator('.blockly-host .blocklySvg').first().waitFor();
  await theme('paper');
  assert.equal(await page.locator('.ed-input').first().evaluate(e=>getComputedStyle(e).fontSize),'16px');
  assert.equal(await page.locator('.divider').getAttribute('aria-valuenow'),'56');
  assert.equal(await page.locator('.app').getAttribute('data-compact'),'true');
  await page.locator('.navbar').getByRole('button',{name:'Learn',exact:true}).click();
  await button('Lessons').click();
  const study=page.locator('.study');
  await study.getByRole('button',{name:'Show solution'}).click();
  assert.match(await study.innerText(),/0 \/ 9 solved/);
  await button('Try again').click();
  await study.locator('textarea').fill('6');
  await button('Check prediction').click();
  assert.match(await study.innerText(),/1 \/ 9 solved/);
  await study.getByLabel('Choose lesson').selectOption({label:'6. Unwind a factorial'});
  await study.locator('textarea').fill('24');
  await button('Check prediction').click();
  assert.equal(await study.locator('.call-tree > li > button').count(),4);
  await study.locator('.call-tree > li > button').last().click();
  assert.equal(await study.locator('.call-tree > li > button').last().getAttribute('aria-current'),'step');
  await button('Next lesson →').click();
  await button('Check repair').click();
  assert.match(await study.innerText(),/Input 1 printed 2/);
  await study.getByLabel('Comparison').selectOption('<');
  await button('Check repair').click();
  assert.match(await study.innerText(),/3 \/ 9 solved/);
  await page.reload();
  await page.locator('.navbar').getByRole('button',{name:'Learn',exact:true}).click();
  await button('Lessons').click();
  assert.match(await study.innerText(),/3 \/ 9 solved/);
  console.log('PASS prediction, replay, recursion, repair and persisted progress');
  await page.goto(base+'splash.html');
  await theme('paper');
  assert.equal(await page.locator('.loading-track').evaluate(e=>getComputedStyle(e,'::after').animationName),'none');
  await page.setViewportSize({width:390,height:844});
  await page.goto(base);
  await button('Menu').click();
  await page.getByRole('menuitem',{name:'Appearance',exact:true}).click();
  await page.locator('.appearance').waitFor();
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await button('Close panel').click();
  await page.locator('.appearance').waitFor({state:'hidden'});
  const phone=await browser.newPage({viewport:{width:360,height:780},isMobile:true,hasTouch:true});
  phone.setDefaultTimeout(8000);
  phone.on('pageerror',e=>errors.push(e.message));
  await phone.goto(base);
  await phone.getByRole('button',{name:'Menu',exact:true}).click();
  await phone.getByRole('menuitem',{name:/^Recent/}).click();
  await phone.getByText('No recent snapshots yet').waitFor();
  await phone.getByRole('menuitem',{name:/All menus/}).click();
  await phone.getByRole('button',{name:'Close menu'}).click();
  await phone.getByRole('button',{name:'Get help',exact:true}).click();
  const help=phone.locator('dialog.learning-guide');
  await help.getByRole('button',{name:'Tutorial'}).click();
  assert(await help.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await help.getByRole('button',{name:'Close guide'}).click();
  const tap=async name=>phone.getByRole('button',{name,exact:true}).first().tap();
  const bar=phone.getByRole('navigation',{name:'Main'});
  const panel=phone.locator('.msheet-panel');
  for(const [width,height] of [[360,780],[844,390],[320,640]]){
    await phone.setViewportSize({width,height});
    await bar.waitFor();
    await phone.locator('.blockly-host .blocklySvg').first().waitFor();
    const atBottom=()=>bar.evaluate(el=>Math.abs(el.getBoundingClientRect().bottom-innerHeight)<=1);
    assert(await atBottom(),'Bottom navigation reaches the viewport edge at '+width);
    assert(await phone.evaluate(()=>document.documentElement.scrollWidth<=innerWidth &&
      [...document.querySelectorAll('.bottomnav button,.runbar button,.hamburger')].every(el=>{
        const r=el.getBoundingClientRect();
        return r.width>=44&&r.height>=44&&r.left>=0&&r.right<=innerWidth+1;
      })), 'Touch targets at '+width);
    await bar.getByRole('button',{name:'More'}).tap();
    await panel.waitFor();
    await phone.waitForFunction(()=>!document.querySelector('.msheet-panel')?.getAnimations().length);
    const before=await panel.boundingBox();
    await tap('Expand panel');
    await phone.waitForFunction(()=>document.querySelector('.msheet-panel')?.dataset.expanded==='true');
    const after=await panel.boundingBox();
    assert(await atBottom(),'Expanded panel keeps the bottom edge at '+width);
    assert(after.height>before.height||after.width>before.width,'Expandable panel at '+width);
    await tap('Collapse panel');
    await bar.getByRole('button',{name:'Code'}).tap();
    await panel.waitFor({state:'hidden'});
    await phone.locator('.ed-input').first().waitFor();
    await bar.getByRole('button',{name:'Blocks'}).tap();
  }
  await phone.close();
  console.log('PASS touch navigation, panel expansion and phone rotation');
  const modules=await browser.newPage({viewport:{width:1440,height:960}});
  modules.setDefaultTimeout(8000);
  modules.on('pageerror',e=>errors.push(e.message));
  await modules.goto(base);
  await modules.evaluate(async()=>{
    const {BUILTIN}=await import('/src/languages/builtin.ts');
    const {extendPack}=await import('/src/languages/sdk.ts');
    const pack=extendPack(BUILTIN.find(p=>p.id==='python'),{
      api:1,id:'api_demo',name:'Demo module',language:'python',blocks:[{
        id:'api_demo_ping',category:'api_demo',shape:'statement',message:'demo.ping',
        nativeOnly:true,code:{open:'demo.ping()'},needs:['import demo']
      }]
    });
    localStorage.setItem('graft-packs',JSON.stringify({python:JSON.stringify(pack)}));
  });
  await modules.reload();
  const label=name=>modules.getByText(name,{exact:true}).first();
  const manage=async name=>{
    await modules.locator('.blocklyTreeRow').filter({has:modules.getByText(name,{exact:true})}).first().click();
    await modules.locator('.blocklyFlyoutButton:visible').filter({hasText:'Manage external modules'}).first().click();
  };
  await manage('Demo module');
  await modules.getByRole('button',{name:'Remove API blocks Demo module'}).click();
  await modules.getByRole('button',{name:'Done',exact:true}).click();
  await label('Demo module').waitFor({state:'hidden'});
  await modules.reload();
  await label('Libraries').waitFor();
  assert.equal(await label('Demo module').count(),0);
  await manage('Libraries');
  await modules.getByRole('button',{name:'Restore API blocks Demo module'}).click();
  await modules.keyboard.press('Escape');
  await label('Demo module').waitFor();
  await modules.close();
  console.log('PASS external module removal, reload and restoration');
  assert.deepEqual(errors,[]);
  console.log('PASS desktop and mobile browser layouts, keyboard navigation, overlays, preferences and splash');
}finally{
  await browser?.close();
  await server.close();
}
