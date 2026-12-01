import type { CodeLine, Expr, LanguageConfigJSON, Stmt } from '../types';
const fill = (t: string, m: Record<string, string>) => t.replace(/\{(\w+)\}/g, (_, k: string) => m[k] ?? '');
const ex = (e: Expr, l: LanguageConfigJSON): string => {
  switch (e.k) {
    case 'num': return String(e.v);
    case 'str': return JSON.stringify(e.v);
    case 'var': return e.n;
    case 'not': return fill(l.not ?? '!{a}', { a: ex(e.a, l) });
    case 'len': return fill(l.len ?? 'len({a})', { a: ex(e.a, l) });
    case 'idx': return fill(l.idx ?? '{a}[{b}]', { a: ex(e.a, l), b: ex(e.b, l) });
    case 'bin': return fill(l.binary, { a: ex(e.a, l), op: l.ops?.[e.op] ?? e.op, b: ex(e.b, l) });
  }
};

/** Regenerates code from the language-neutral program; the block program is never touched on hot-swap. */
export function generate(prog: Stmt[], l: LanguageConfigJSON): { lines: CodeLine[]; warnings: string[] } {
  const lines: CodeLine[] = []; const warnings: string[] = [];
  const walk = (ss: Stmt[], d: number) => {
    const pad = l.indent.repeat(d);
    for (const s of ss) {
      const t = l.templates[s.kind];
      if (!t) { warnings.push(`"${s.kind}" is not supported by ${l.name}`); lines.push({ text: `${pad}// unsupported: ${s.kind}`, blockId: s.id }); continue; }
      const m: Record<string, string> = {};
      if ('name' in s) m.name = s.name;
      if ('value' in s) m.value = ex(s.value, l);
      if (s.kind === 'repeat') m.times = ex(s.times, l);
      if (s.kind === 'if' || s.kind === 'while') m.cond = ex(s.cond, l);
      if (s.kind === 'for') { m.from = ex(s.from, l); m.to = ex(s.to, l); }
      lines.push({ text: pad + fill(t.open, m), blockId: s.id });
      if ('body' in s) {
        walk(s.body, d + 1);
        if (s.kind === 'if' && s.orelse?.length) {
          if (t.else) { lines.push({ text: pad + t.else }); walk(s.orelse, d + 1); }
          else { warnings.push(`"else" is not supported by ${l.name}`); lines.push({ text: `${pad}// unsupported: else` }); }
        }
        if (t.close) lines.push({ text: pad + t.close });
      }
    }
  };
  walk(prog, 0);
  return { lines, warnings };
}
