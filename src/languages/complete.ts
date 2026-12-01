import type { LanguageConfigJSON, StmtKind, Template } from '../types';
export interface Suggestion { label: string; detail: string; insert: string; cursor: number }
const DEF: Record<string, string> = { name: 'item', value: '0', times: '3', cond: 'x > 0', from: '0', to: '10' };
const WHAT: Record<StmtKind, string> = { set: 'set a variable', change: 'change a variable', print: 'show output', push: 'add to a list', repeat: 'repeat loop', for: 'count with a variable', while: 'loop while true', if: 'if condition' };
const BLOCKS: StmtKind[] = ['repeat', 'for', 'while', 'if'];

/** Suggestions come from the active language's templates, so hot-swapping a language changes them too. */
export function suggest(text: string, caret: number, l: LanguageConfigJSON, force = false): { items: Suggestion[]; start: number } {
  const before = text.slice(0, caret);
  const prefix = before.match(/[A-Za-z_]\w*$/)?.[0] ?? ''; const start = caret - prefix.length;
  if (!prefix && !force) return { items: [], start };
  const lineStart = before.lastIndexOf('\n') + 1;
  const indent = before.slice(lineStart).match(/^\s*/)![0];
  const atLineStart = before.slice(lineStart, start).trim() === '';
  const p = prefix.toLowerCase(); const out: Suggestion[] = []; const seen = new Set<string>();
  const fill = (t: string) => t.replace(/\{(\w+)\}/g, (_, k: string) => DEF[k] ?? k);
  const entries = Object.entries(l.templates) as [StmtKind, Template][];
  if (atLineStart) {
    for (const [kind, t] of entries) {
      const kw = t.open.match(/^[A-Za-z_.]+/)?.[0] ?? '';
      if (![kw, kind].some((k) => k.toLowerCase().startsWith(p))) continue;
      const head = fill(t.open); const block = BLOCKS.includes(kind);
      const body = block ? `\n${indent}${l.indent}` : ''; const tail = block && t.close ? `\n${indent}${t.close}` : '';
      out.push({ label: kw || kind, detail: WHAT[kind], insert: head + body + tail, cursor: (head + body).length }); seen.add(kw || kind);
    }
  }
  const kws = new Set<string>();
  entries.forEach(([, t]) => t.open.replace(/\{\w+\}/g, ' ').match(/[A-Za-z_]\w*/g)?.forEach((w) => kws.add(w)));
  const rest = `${text.slice(0, start)} ${text.slice(caret)}`;
  new Set(rest.match(/(?<![.\w])[A-Za-z_]\w*/g) ?? []).forEach((w) => {
    if (!kws.has(w) && w !== prefix && w.toLowerCase().startsWith(p)) { out.push({ label: w, detail: 'variable', insert: w, cursor: w.length }); seen.add(w); }
  });
  kws.forEach((w) => { if (!seen.has(w) && w.toLowerCase().startsWith(p) && w !== prefix) out.push({ label: w, detail: 'keyword', insert: w, cursor: w.length }); });
  return { items: out.slice(0, 8), start };
}
