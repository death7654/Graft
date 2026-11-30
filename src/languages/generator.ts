import type { CodeLine, Expr, LanguageConfigJSON, Stmt } from '../types';
const fill = (t: string, m: Record<string, string>) => t.replace(/\{(\w+)\}/g, (_, k: string) => m[k] ?? '');
const ex = (e: Expr, l: LanguageConfigJSON): string =>
  e.k === 'num' ? String(e.v) : e.k === 'var' ? e.n : fill(l.binary, { a: ex(e.a, l), op: e.op, b: ex(e.b, l) });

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
      if (s.kind === 'if') m.cond = ex(s.cond, l);
      lines.push({ text: pad + fill(t.open, m), blockId: s.id });
      if ('body' in s) { walk(s.body, d + 1); if (t.close) lines.push({ text: pad + t.close }); }
    }
  };
  walk(prog, 0);
  return { lines, warnings };
}
