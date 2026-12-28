import {it,expect} from 'vitest';
import {mkdtemp,writeFile,unlink,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {updateIndex,findSymbol} from '../scripts/index.mjs';
import {BUILTIN} from '../src/languages/builtin';
import {parseCode} from '../src/languages/parser';
import {analyzeComplexity} from '../src/analysis/complexity';
import {occurrences} from '../src/analysis/symbols';

it('reuses unchanged files, invalidates symbols, and rolls back failed index writes',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'graft-index-'));
  const path=join(dir,'local.sqlite'),file=join(dir,'example.py');
  const tools={languages:BUILTIN,parse:parseCode,complexity:analyzeComplexity,occurrences,version:1};
  try {
    await writeFile(file,'n = 2\nprint(n)');
    expect((await updateIndex(dir,path,tools)).parsed).toBe(1);
    expect((await updateIndex(dir,path,tools)).reused).toBe(1);
    expect(findSymbol(path,'n')).toHaveLength(2);
    await writeFile(file,'m = 3');
    await expect(updateIndex(dir,path,{...tools,occurrences:()=>{throw Error('interrupted');}})).rejects.toThrow();
    expect(findSymbol(path,'n')).toHaveLength(2);
    await updateIndex(dir,path,tools);
    expect(findSymbol(path,'n')).toHaveLength(0);
    expect(findSymbol(path,'m')).toHaveLength(1);
    await unlink(file);
    expect((await updateIndex(dir,path,tools)).removed).toBe(1);
    expect(findSymbol(path,'m')).toHaveLength(0);
  } finally {
    for (const f of [file,path]) await rm(f,{force:true});
    const {rmdir}=await import('node:fs/promises');
    await rmdir(dir);
  }
});
