import {expect,it} from 'vitest';
import {readSourceBytes,sourceBytes,archiveEntries} from '../src/services/sourceBytes';
import {projectZip} from '../src/services/archive';
import {sourceTree} from '../src/languages/sourceTree';
import {BUILTIN} from '../src/languages/builtin';
import {importProject} from '../src/languages/importProject';

const text='# \u03bb \u{1f331}\r\nprint(2)\n';
it.each([undefined,'utf8-bom','utf16le','utf16be'] as const)('retains %s bytes through import, persistence and ZIP',async encoding=>{
  const bytes=sourceBytes(text,encoding);
  const decoded=readSourceBytes(bytes.buffer);
  expect(decoded.text).toBe(text);
  expect(decoded.encoding).toBe(encoding);
  const project=importProject([{path:'folder/demo.py',...decoded}],BUILTIN)!;
  const reopened=JSON.parse(JSON.stringify(project));
  const [source]=sourceTree(reopened.files,reopened.other);
  expect(source.path).toBe('demo.py');
  const archive=projectZip(archiveEntries([['sources/demo.py',source.text,source.encoding]]));
  const buffer=await archive.arrayBuffer();
  const header=new DataView(buffer);
  const offset=30+header.getUint16(26,true)+header.getUint16(28,true);
  expect(new Uint8Array(buffer,offset,header.getUint32(18,true))).toEqual(bytes);
});

it('recognizes both byte orders and rejects malformed input without replacement',()=>{
  const decode=(...bytes:number[])=>readSourceBytes(new Uint8Array(bytes).buffer);
  expect(decode(255,254,65,0)).toEqual({text:'A',encoding:'utf16le'});
  expect(decode(254,255,0,65)).toEqual({text:'A',encoding:'utf16be'});
  expect(decode(239,187,191,65)).toEqual({text:'A',encoding:'utf8-bom'});
  for(const bytes of [[255],[0],[255,254,65],[254,255,216,0],[0,0,254,255],[255,254,0,0],[192,175]])
    expect(()=>decode(...bytes)).toThrow();
  expect(()=>sourceBytes('\ud800')).toThrow();
});
