import {expect,it,vi} from 'vitest';
import {readFile} from 'node:fs/promises';
import {SymbolSearch,indexBudget} from '../src/analysis/symbolSearch';
import {SymbolCatalog} from '../src/analysis/symbolCatalog';
import {ImportCache} from '../src/languages/importCache';
import {loadSyntax} from '../src/languages/syntaxAssets';
import {BUILTIN} from '../src/languages/builtin';
import type {SourceFile} from '../src/languages/project';

function file(name:string,n:number):SourceFile{
  return {name,program:Array.from({length:n},(_,i)=>({
    kind:'set',id:String(i),name,value:{k:'num',v:i}
  }))};
}

it('bounds batches and pages, replaces changed slots and discards truncated files',async()=>{
  const search=new SymbolSearch();
  try{
    const a=file('alpha',indexBudget.statements+1),b=file('beta',9);
    const initial=[a,b];
    const first=await search.search(initial,'=alpha');
    expect(first?.count).toBe(a.program.length+9);
    expect(first?.hits).toHaveLength(41);
    expect(search.usage).toMatchObject({batches:2,peakStatements:indexBudget.statements});
    expect((await search.search(initial,'aph',1))?.hits[0].block).toBe('40');
    expect((await search.search([{...a},b],'=beta'))?.hits).toHaveLength(9);
    expect(search.usage.batches).toBe(2);
    expect(await search.search([b],'=alpha')).toEqual({count:9,hits:[]});
    expect((await search.search([b],'=beta'))?.hits.every(hit=>hit.file===0)).toBe(true);
    expect(await search.search([],'')).toEqual({count:0,hits:[]});
  }finally{search.dispose();}
});

it('coalesces stale queries and cancels work during fallback indexing',async()=>{
  vi.stubGlobal('Worker',class{constructor(){throw Error('unavailable');}});
  const search=new SymbolSearch();
  try{
    const files=[file('alpha',2),file('beta',1)];
    const early=search.search(files,'a');
    const current=search.search(files,'=beta');
    expect(await early).toBeUndefined();
    expect((await current)?.hits).toMatchObject([{symbol:'beta',file:1}]);
    const cancelled=search.search([file('cancelled',1)],'');
    search.cancel();
    expect(await cancelled).toBeUndefined();
    expect((await search.search(files,'=cancelled'))?.hits).toEqual([]);
  }finally{search.dispose();vi.unstubAllGlobals();}
});

it('reindexes after a worker failure without duplicating acknowledged files',async()=>{
  const catalog=new SymbolCatalog();
  let requests=0;
  const terminate=vi.fn();
  vi.stubGlobal('Worker',class{
    terminate=terminate;
    onmessage?:(event:{data:unknown})=>void;
    onerror?:()=>void;
    postMessage(message:Parameters<SymbolCatalog['handle']>[0]){
      if(++requests===2)this.onerror?.();
      else this.onmessage?.({data:catalog.handle(message)});
    }
  });
  const search=new SymbolSearch();
  try{
    const files=Array.from({length:40},(_,i)=>file('item'+i,1));
    const result=await search.search(files,'=item39');
    expect(result?.count).toBe(40);
    expect(result?.hits[0].file).toBe(39);
    expect(terminate).toHaveBeenCalledOnce();
  }finally{search.dispose();vi.unstubAllGlobals();}
});

it('limits retained trees independently of reports and validates content even with unchanged timestamps',async()=>{
  await loadSyntax(url=>readFile(url.replace(/^\//,'')),new Set(['python']));
  const py=BUILTIN.find(l=>l.id==='python')!;
  const cache=new ImportCache(100,3,1);
  try{
    const read=cache.reader([py]);
    const a={path:'a.py',text:'a = 1',mtime:1};
    const result=read(a,py);
    read({...a,path:'b.py'},py);
    expect(cache.usage).toEqual({files:2,characters:10,sessions:1});
    expect(read({...a,mtime:2},py)).toBe(result);
    expect(read({...a,text:'a = 2',mtime:2},py).prog?.[0]).toMatchObject({value:{v:2}});
    expect(cache.usage.sessions).toBe(1);
  }finally{cache.dispose();}
  expect(cache.usage).toEqual({files:0,characters:0,sessions:0});
});
