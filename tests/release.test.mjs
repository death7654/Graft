import {expect,it} from 'vitest';
import {releaseCheck,validateVersions} from '../scripts/release.mjs';
import {selectArtifact} from '../scripts/sign-android.mjs';

it('finds Android release variants in Gradle directories and Tauri filenames',()=>{
  const apk='universal/release/app-unsigned.apk';
  expect(selectArtifact(['universal/debug/app.apk','arm64/release/app.apk',apk],'apk')).toBe(apk);
  expect(selectArtifact(['universalRelease/app.aab'],'aab')).toBe('universalRelease/app.aab');
  expect(selectArtifact(['app-universal-release-unsigned.apk'],'apk')).toBe('app-universal-release-unsigned.apk');
  expect(selectArtifact(['release/app-release.aab'],'aab')).toBe('release/app-release.aab');
});
it('rejects missing, debug, split-only and ambiguous Android artifacts',()=>{
  for(const files of [[],['universalDebug/app.aab'],['arm64/release/app.aab'],['release/a.aab','release/b.aab']]){
    expect(()=>selectArtifact(files,'aab')).toThrow(/Expected one universal release/);
  }
});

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
