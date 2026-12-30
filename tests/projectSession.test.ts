import {expect,it} from 'vitest';
import {ProjectSession} from '../src/services/projectSession';

it('uses revisions only for the loaded destination and keeps them on failure',async()=>{
  const disk=new ProjectSession();
  disk.reset({root:'one',name:'a',revision:'old'});
  await expect(disk.save('one','a',async expected=>{
    expect(expected).toBe('old');
    throw Error('External edit');
  })).rejects.toThrow('External edit');
  await disk.save('one','a',async expected=>{
    expect(expected).toBe('old');
    return {path:'one/a',revision:'new'};
  });
  await disk.save('one','a',async expected=>{
    expect(expected).toBe('new');
    return {path:'one/a',revision:'next'};
  });
  await disk.save('two','a',async expected=>{
    expect(expected).toBeUndefined();
    return {path:'two/a',revision:'other'};
  });
});

it('ignores delayed completion after switching projects and rejects overlapping saves',async()=>{
  const disk=new ProjectSession();
  let finish!:()=>void;
  const pending=disk.save('root','a',()=>new Promise(resolve=>{
    finish=()=>resolve({path:'root/a',revision:'stale'});
  }));
  await expect(disk.save('root','a',async()=>{throw Error('unexpected write');})).rejects.toThrow('in progress');
  disk.reset({root:'root',name:'a',revision:'current'});
  finish();
  expect(await pending).toBeUndefined();
  await disk.save('root','a',async expected=>{
    expect(expected).toBe('current');
    return {path:'root/a',revision:'latest'};
  });
});
