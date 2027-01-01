import {beforeAll,expect,it} from 'vitest';
import {readFile} from 'node:fs/promises';
import {BUILTIN} from '../src/languages/builtin';
import {blockRegistry} from '../src/languages/contracts';
import {loadSyntax} from '../src/languages/syntaxAssets';
import {setCustomIndex} from '../src/languages/customInfo';
import {starter,seal,verifyBundle,supports,appVersion,type Bundle} from '../src/languages/bundle';

beforeAll(async()=>{
  setCustomIndex(BUILTIN);
  await loadSyntax(url=>readFile(url.replace(/^\//,'')));
},30000);

it('round trips the starter without registering an unreviewed extension',async()=>{
  const b=await starter();
  const {pack}=await verifyBundle(JSON.stringify(b));
  expect(blockRegistry.get(pack.id)).toBeUndefined();
  try{
    blockRegistry.bindDialect(pack.id,b.base);
    expect(blockRegistry.get(pack.id)?.grammar).toBe(b.manifest.grammar);
  }finally{blockRegistry.unbindDialect(pack.id);}
  expect(blockRegistry.get(pack.id)).toBeUndefined();
});
it('uses inclusive numeric compatibility bounds',async()=>{
  const b=await starter();
  expect(supports(b,appVersion)).toBe(true);
  const range={...b,minimum:'1.0.9',maximum:'1.0.11'};
  expect(['1.0.8','1.0.9','1.0.10','1.0.11','1.1.0'].map(v=>supports(range,v))).toEqual([false,true,true,true,false]);
});
it('rejects tampering, executable permissions, incompatible releases and fixture drift',async()=>{
  const b=await starter();
  const verify=async(change:Partial<Bundle>)=>verifyBundle(JSON.stringify(await seal({...b,...change})));
  await expect(verifyBundle(JSON.stringify({...b,docs:'changed'}))).rejects.toThrow(/integrity/);
  await expect(verify({permissions:['native']})).rejects.toThrow(/Executable/);
  await expect(verify({minimum:'999.0.0'})).rejects.toThrow(/Requires Graft/);
  await expect(verify({fixtures:[{source:'print(42)',expected:['while']}]})).rejects.toThrow(/Fixture expected/);
});
