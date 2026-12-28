import type { BuiltinKind, LanguageConfigJSON } from '../types';
import { highlightOf } from './highlight';
export interface Suggestion { label: string; detail: string; insert: string; cursor: number }
const DEF: Record<string, string> = { name: 'item', value: '0', times: '3', cond: 'x > 0', from: '0', to: '10', iter: 'i', fmt: '%d' };
const WHAT: Record<BuiltinKind, string> = { set: 'set a variable', change: 'change a variable', print: 'show output', push: 'add to a list', repeat: 'repeat loop', for: 'count with a variable', while: 'loop while true', if: 'if condition', break: 'leave the loop', continue: 'next round' };
const BLOCKS: BuiltinKind[] = ['repeat', 'for', 'while', 'if'];
interface Entry { id: string; open: string; close?: string; detail: string; block: boolean; defs: Record<string, string> }

/** Suggestions come from the active language's templates and custom blocks, so hot-swapping a language changes them too. */
export function suggest(text: string, caret: number, l: LanguageConfigJSON, force = false): { items: Suggestion[]; start: number } {
  const before = text.slice(Math.max(0,caret-8192), caret);
  const prefix = before.match(/[A-Za-z_]\w*$/)?.[0] ?? ''; const start = caret - prefix.length;
  if (!prefix && !force) return { items: [], start };
  const lineStart = before.lastIndexOf('\n') + 1;
  const indent = before.slice(lineStart).match(/^\s*/)![0];
  const atLineStart = before.slice(lineStart, before.length-prefix.length).trim() === '';
  const p = prefix.toLowerCase(); const out: Suggestion[] = []; const seen = new Set<string>();
  const entries: Entry[] = [];
  for (const [kind, t] of Object.entries(l.templates) as [BuiltinKind, { open: string; close?: string }][]) entries.push({ id: kind, open: t.open, close: t.close, detail: WHAT[kind], block: BLOCKS.includes(kind), defs: DEF });
  for (const d of l.customBlocks ?? []) {
    if (d.shape === 'value') continue;
    const defs = { ...DEF, ...Object.fromEntries((d.args ?? []).map((a) => [a.name, String(a.default ?? (a.kind === 'name' ? 'x' : a.kind === 'dropdown' ? a.options?.[0] ?? '' : 0))])) };
    entries.push({ id: d.id, open: d.code.open, close: d.code.close, detail: d.message.replace(/\{(\w+)\}/g, '…'), block: d.shape === 'container', defs });
  }
  if (atLineStart) {
    for (const e of entries) {
      const kw = e.open.match(/^[A-Za-z_.:]+/)?.[0] ?? '';
      if (![kw, e.id].some((k) => k.toLowerCase().startsWith(p))) continue;
      const head = e.open.replace(/\{(\w+)\}/g, (_, k: string) => e.defs[k] ?? k);
      const body = e.block ? `\n${indent}${l.indent}` : ''; const tail = e.block && e.close ? `\n${indent}${e.close}` : '';
      out.push({ label: kw || e.id, detail: e.detail, insert: head + body + tail, cursor: (head + body).length }); seen.add(kw || e.id);
    }
  }
  const kws = new Set<string>(highlightOf(l).keywords);
  entries.forEach((e) => e.open.replace(/\{\w+\}/g, ' ').match(/[A-Za-z_]\w*/g)?.forEach((w) => kws.add(w)));
  const rest = `${text.slice(Math.max(0,start-32000), start)} ${text.slice(caret,caret+32000)}`;
  new Set(rest.match(/(?<![.\w])[A-Za-z_]\w*/g) ?? []).forEach((w) => {
    if (!kws.has(w) && w !== prefix && w.toLowerCase().startsWith(p)) { out.push({ label: w, detail: 'variable', insert: w, cursor: w.length }); seen.add(w); }
  });
  kws.forEach((w) => { if (!seen.has(w) && w.toLowerCase().startsWith(p) && w !== prefix) out.push({ label: w, detail: 'keyword', insert: w, cursor: w.length }); });
  return { items: out.slice(0, 8), start };
}
