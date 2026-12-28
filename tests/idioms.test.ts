import { expect, it } from 'vitest';
import { BUILTIN } from '../src/languages/builtin';
import { parseCode, parseExpr } from '../src/languages/parser';
import { generate } from '../src/languages/generator';
import { runProgram } from '../src/engine/interpreter';
import { setCustomIndex, simLookup } from '../src/languages/customInfo';

setCustomIndex(BUILTIN);
for (const pack of BUILTIN) {
  const defs = pack.customBlocks?.filter(d => d.category === 'idioms') ?? [];
  it(pack.id + ' has a dedicated toolbox group', () => {
    expect(defs.length).toBeGreaterThan(0);
    expect(pack.categories.find(c => c.id === 'idioms')?.blocks).toEqual(defs.map(d => d.id));
  });
  for (const d of defs) it(pack.id + ' reads and emits ' + d.id, () => {
    const line = d.code.open.replace(/\{(\w+)\}/g, (_, k) => k === 'value' ? '42' : k + 'X');
    if(d.shape==='value'){
      const expr=parseExpr(line,pack);
      expect(expr).toMatchObject({k:'custom',block:pack.id+'.'+d.id});
      expect(generate([{id:'p',kind:'print',value:expr}],pack).lines.some(l=>l.text.includes(line))).toBe(true);
      return;
    }
    const field = pack.id === 'c' && d.id === 'int_field';
    const parsed = parseCode(field ? 'struct Record {\n' + line + '\n};' : line + '\n' + (d.code.close ?? ''), pack);
    expect(parsed.error).toBeUndefined();
    const first = parsed.prog?.[0];
    expect(field && first?.kind === 'custom' ? first.bodies.body[0] : first).toMatchObject({ block: pack.id + '.' + d.id });
    expect(generate(parsed.prog!, pack).lines.map(l => l.text.trim())).toContain(line);
    if(d.nativeOnly)expect(runProgram(parsed.prog!, 10, simLookup)[0].label).toContain('Native Run');
    else expect(d.sim).toBeDefined();
  });
}
