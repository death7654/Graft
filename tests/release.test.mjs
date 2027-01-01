import {expect,it} from 'vitest';
import {releaseCheck,validateVersions} from '../scripts/release.mjs';

it('keeps the shipped app, lockfiles and bundle metadata synchronized',()=>{
  expect(releaseCheck()).toMatch(/^v\d+\.\d+\.\d+$/);
});
it('rejects mismatched or missing lock versions and unrelated tags',()=>{
  const versions={'package.json':'1.2.3','Cargo.lock':'1.2.3'};
  expect(validateVersions(versions,'v1.2.3')).toBe('v1.2.3');
  for(const tag of ['main','v1.2.4','v1.2.3-beta','']) {
    expect(()=>validateVersions(versions,tag)).toThrow();
  }
  for(const value of [undefined,'1.2.2']) {
    expect(()=>validateVersions({...versions,'Cargo.lock':value})).toThrow(/Cargo.lock/);
  }
});
