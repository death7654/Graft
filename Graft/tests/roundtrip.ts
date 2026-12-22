import { execSync } from 'child_process';
import * as fs from 'fs';
import { validatePack } from '../src/languages/pack';
import { generate } from '../src/languages/generator';
import { parseCode } from '../src/languages/parser';
import { runProgram } from '../src/engine/interpreter';
import py from '../src/languages/packs/python.json';
import c from '../src/languages/packs/c.json';
import cpp from '../src/languages/packs/cpp.json';
import js from '../src/languages/packs/javascript.json';
import lua from '../src/languages/packs/lua.json';
import type { Stmt } from '../src/types';

const n = (v: number) => ({ k: 'num' as const, v }); const v = (x: string) => ({ k: 'var' as const, n: x });
const prog: Stmt[] = [
  { id: 'g0', kind: 'set', name: 'total', value: { k: 'num', v: 0 } },
  { id: 'fa', kind: 'function', name: 'add', params: ['s'], body: [{ id: 'a1', kind: 'change', name: 'total', value: { k: 'num', v: 3 } }, { id: 'a2', kind: 'print', value: { k: 'var', n: 's' } }] },
  { id: 'a3', kind: 'invoke', name: 'add', args: [{ k: 'str', v: 'hi' }] }, { id: 'a4', kind: 'print', value: { k: 'var', n: 'total' } },
  { id: 'f', kind: 'function', name: 'big', params: ['x'], body: [
    { id: 'i', kind: 'if', cond: { k: 'bin', op: '>', a: v('x'), b: n(5) }, body: [{ id: 'r', kind: 'return', value: n(1) }] },
    { id: 'r2', kind: 'return', value: n(0) }] },
  { id: 'g', kind: 'function', name: 'show', params: [], body: [{ id: 'z', kind: 'set', name: 'h', value: n(2.5) }, { id: 'q', kind: 'print', value: v('h') }] },
  { id: 's', kind: 'set', name: 'y', value: { k: 'call', name: 'big', args: [n(9)] } },
  { id: 'p', kind: 'print', value: v('y') },
  { id: 'c', kind: 'invoke', name: 'show', args: [] },
];
const run: Record<string, string> = { python: 'python3 o.py', c: 'gcc o.c -o oc && ./oc', cpp: 'g++ o.cpp -o ocpp && ./ocpp', javascript: 'node o.js', lua: 'lua o.lua' };
const expected = runProgram(prog).at(-1)!.output.join('\n');
let failed = 0;
for (const raw of [py, c, cpp, js, lua]) {
  const l = validatePack(raw).pack!;
  const code = generate(prog, l).lines.map((x) => x.text).join('\n');
  fs.writeFileSync(`o.${l.fileExtension}`, code);
  const back = parseCode(code, l);
  const same = !!back.prog && generate(back.prog, l).lines.map((x) => x.text).join('\n') === code;
  let ran = 'skipped (not installed)';
  try { execSync(`command -v ${run[l.id].split(' ')[0]}`, { stdio: 'ignore' }); try { ran = execSync(run[l.id]).toString().replace(/\r\n/g, '\n').trim() === expected ? 'ok' : 'WRONG OUTPUT'; } catch { ran = 'FAILED'; } } catch { /* tool missing */ }
  if (!same || ran === 'WRONG OUTPUT' || ran === 'FAILED') { failed++; console.log(code, back.error ?? ''); }
  console.log(l.id, 'run:', ran, '| round-trip:', same ? 'ok' : 'FAILED');
}
process.exit(failed ? 1 : 0);
