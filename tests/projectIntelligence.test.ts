import {it,expect,vi} from 'vitest';
import {resolveCalls,renameFunction} from '../src/analysis/calls';
import {ImportCache} from '../src/languages/importCache';
import {importBackground} from '../src/languages/background';
import {BUILTIN} from '../src/languages/builtin';
import {parseCode} from '../src/languages/parser';

const py=BUILTIN[0];
const file=(name:string,text:string)=>({name,program:parseCode(text,py).prog!});
const files=[file('main','print(double(2))'),file('utils','def double(x):\n    return x + x')];
it('links calls to definitions and renames without mutating the original project',()=>{
  const {calls,definitions}=resolveCalls(files);
  expect(calls[0]).toMatchObject({status:'resolved',target:{file:1}});
  const next=renameFunction(files,definitions[0].key,'twice');
  expect(resolveCalls(next).calls[0]).toMatchObject({name:'twice',status:'resolved'});
  expect(resolveCalls(files).calls[0].name).toBe('double');
  expect(()=>renameFunction(files,definitions[0].key,'x')).toThrow(/parameter/);
});
it('prefers local functions and reports arity, ambiguity and external calls',()=>{
  const local=file('more','def double(y):\n    return y\nprint(double())\nprint(other(1))');
  const {calls}=resolveCalls([...files,local]);
  expect(calls.map(c=>c.status)).toEqual(['ambiguous','arity','external']);
  expect(calls[1].target?.file).toBe(2);
  expect(()=>renameFunction([...files,local],'fn0','twice')).toThrow();
});
it('invalidates imported ASTs by content, language and LRU capacity',()=>{
  const cache=new ImportCache(100,1), a={path:'a.py',text:'x = 1'};
  const read=cache.reader([py]), result=read(a,py);
  expect(cache.reader([py])(a,py)).toBe(result);
  read({...a,path:'b.py'},py);
  expect(read(a,py)).not.toBe(result);
  const changed=read({...a,text:'x = 2'},py);
  expect(changed.prog?.[0]).toMatchObject({value:{v:2}});
  expect(cache.reader([{...py,version:'2.1'}])({...a,text:'x = 2'},py)).not.toBe(changed);
});
it('aborts a running background job and discards the worker',async()=>{
  const terminate=vi.fn();
  vi.stubGlobal('Worker',class {terminate=terminate;postMessage(){}});
  try {
    const controller=new AbortController();
    const result=importBackground([{path:'main.py',text:' '.repeat(40000)}],[py],undefined,controller.signal);
    controller.abort();
    expect(await result).toBeNull();
    expect(terminate).toHaveBeenCalledOnce();
  } finally {vi.unstubAllGlobals();}
});

import {compareBlocks} from '../src/analysis/changes';
it('compares explanations independent of transient IDs and detects moves',()=>{
  const a=file('a','x = 1\nprint(x)\nx = 2').program;
  const b=file('b','x = 1\nx = 2\nprint(x)').program;
  expect(compareBlocks(a,structuredClone(a))).toEqual([]);
  const changes=compareBlocks(a,b);
  expect(changes.map(c=>c.side).sort()).toEqual(['added','removed']);
});
