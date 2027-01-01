import {it,expect} from 'vitest';
import {validPath,projectZip} from '../src/services/archive';
import config from '../src-tauri/tauri.conf.json';
import permissions from '../src-tauri/capabilities/default.json';

it('limits production content and removes the unused opener grant',()=>{
  const csp=config.app.security.csp;
  expect(csp).toContain("default-src 'self'");
  expect(csp).toContain("object-src 'none'");
  expect(csp).not.toContain("'unsafe-eval'");
  expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
  expect(permissions.permissions).not.toContain('opener:default');
});
it('prevents portable archives from targeting reserved files',()=>{
  for(const path of ['src/NUL.txt','prn','LPT2.py','lib/COM\u00b9.dll','x/aux .txt','../outside','src/.hidden']){
    expect(validPath(path),path).toBe(false);
    expect(()=>projectZip([[path,'']])).toThrow();
  }
  for(const path of ['lib/console.py','src/compute.cpp','com10.txt'])expect(validPath(path)).toBe(true);
});
