import {expect,it} from 'vitest';
import {sourceRegions,replaceRegion} from '../src/languages/regions';
import {decodeSource} from '../src/services/tauriBridge';
it.each(['','\n','\r\n','\ufeff未知\r\n\nfunc 🌱() {\n}\r\n','\n'.repeat(2000),'module a\rclass b\r'])('covers every source character %#',text=>{
  const regions=sourceRegions(text);
  expect(regions.map(r=>text.slice(r.start,r.end)).join('')).toBe(text);
  for(const r of regions){
    expect(r.last-r.line).toBeLessThan(80);
    expect(replaceRegion(text,r,text.slice(r.start,r.end).replace(/\r\n?/g,'\n'))).toBe(text);
  }
});
it('uses local labels and preserves mixed line endings outside edits',()=>{
  const text='start\r\nwidget A\r\nbody\nend\r\nfunc f';
  const regions=sourceRegions(text,[{prefix:'widget',kind:'View'}]);
  expect(regions.map(r=>r.kind)).toEqual(['Source','View','Function']);
  expect(replaceRegion(text,regions[1],'widget A\nother\nend\n')).toBe(text.replace('body','other'));
});
it('preserves the UTF-8 BOM and rejects invalid text',()=>{
  expect(decodeSource(new Uint8Array([239,187,191,65]).buffer)).toBe('\ufeffA');
  for(const c of [0,255])expect(()=>decodeSource(new Uint8Array([c]).buffer)).toThrow();
});
