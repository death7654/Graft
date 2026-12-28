import {it,expect} from 'vitest';
import {analyzeBlocks} from '../src/analysis/semantics';
import {parseCode} from '../src/languages/parser';
import {BUILTIN} from '../src/languages/builtin';
const inspect=(code:string)=>analyzeBlocks(parseCode(code,BUILTIN[0]).prog!);
it('links type changes and zero division to the offending blocks',()=>{
 const r=inspect('x = 2\nx = "text"\nprint(3 / 0)');
 expect(r.bindings.map(b=>b.type)).toEqual(['number','text']);
 expect(r.issues.map(i=>i.message)).toEqual([expect.stringContaining('changes'),expect.stringContaining('zero')]);
});
it('joins conditional types and isolates function scopes',()=>{
 const r=inspect('x = 3\nif x:\n    x = "s"\ny = x\ndef test(x):\n    z = x\n    return z\ntest(1, 2)');
 expect(r.bindings.slice(-2).map(b=>b.type)).toEqual(['unknown','unknown']);
 expect(r.issues.some(i=>i.message.includes('expects 1'))).toBe(true);
});

import {runProgram} from '../src/engine/interpreter';
it('stops exponential text growth before exhausting memory',()=>{
 const p=parseCode('x = "a"\nwhile 1:\n    x = x + x',BUILTIN[0]).prog!;
 expect(()=>runProgram(p)).toThrow('Simulator text limit');
});
