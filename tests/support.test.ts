import {it,expect} from 'vitest';
import {redact,verifyNotice} from '../src/services/support';
import {statistics} from '../src/services/dataLab';
import {previewDataset} from '../src/services/dataset';

it('removes common report secrets and bounds the preview',()=>{
  const output=redact('Ann@example.org\nC:\\private\\sample.csv\nAPI_KEY=private\nToken abc\nok');
  expect(output).not.toMatch(/Ann|private|abc/);
  expect(output).toContain('ok');
});
it('accepts signed offline help only from the configured publisher',async()=>{
  const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
  const key=JSON.stringify(await crypto.subtle.exportKey('jwk',pair.publicKey));
  const payload=JSON.stringify({version:'2.0.0',docs:'Tutorial',notes:'Changes'});
  const sig=await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},pair.privateKey,new TextEncoder().encode(payload));
  const raw=JSON.stringify({payload,signature:btoa(String.fromCharCode(...new Uint8Array(sig)))});
  expect((await verifyNotice(raw,key)).docs).toBe('Tutorial');
  await expect(verifyNotice(raw,'')).rejects.toThrow(/trusted/);
  await expect(verifyNotice(raw.replace('Tutorial','Changed'),key)).rejects.toThrow(/Signature/);
});
it('retains stable frequency ties while promoting a late frequent label',()=>{
  const table=previewDataset('x.csv',['label',...Array.from({length:50},(_,i)=>'item'+i),'item49'].join('\n'));
  const top=statistics(table,0).frequencies;
  expect(top).toHaveLength(20);
  expect(top[0]).toEqual(['item49',2]);
  expect(top[19]).toEqual(['item18',1]);
});
