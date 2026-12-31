import type { HighlightConfig, LanguageConfigJSON } from '../types';

const C_KW = 'auto break case char const continue default do double else enum extern float for goto if inline int long register return short signed sizeof static struct switch typedef union unsigned void volatile while NULL true false';
const MODES: Record<string, Required<Pick<HighlightConfig, 'keywords' | 'lineComment' | 'strings' | 'preprocessor'>> & { blockComment?: [string, string] }> = {
  python: { keywords: 'and as assert break class continue def del elif else except False finally for from global if import in is lambda None nonlocal not or pass raise return True try while with yield print len range int input abs'.split(' '), lineComment: '#', strings: ['"', "'"], preprocessor: false },
  c: { keywords: C_KW.split(' '), lineComment: '//', blockComment: ['/*', '*/'], strings: ['"', "'"], preprocessor: true },
  cpp: { keywords: `${C_KW} bool class namespace new delete private public protected template this using virtual std string vector cout cin cerr endl nullptr static_cast`.split(' '), lineComment: '//', blockComment: ['/*', '*/'], strings: ['"', "'"], preprocessor: true },
  javascript: { keywords: 'async await break case catch class const continue default delete do else export extends false finally for function if import in instanceof let new null of return super switch this throw true try typeof undefined var void while yield console'.split(' '), lineComment: '//', blockComment: ['/*', '*/'], strings: ['"', "'", '`'], preprocessor: false },
  plain: { keywords: [], lineComment: '//', strings: ['"', "'"], preprocessor: false },
};

/** The pack's own highlight settings win; anything it leaves out comes from its syntaxHighlightMode (or a plain default). */
const keywords=import.meta.glob('./modules/*/keywords.json',{eager:true,import:'default'}) as Record<string,string[]>;
export function languageWords(id:string){return keywords['./modules/'+id+'/keywords.json']??[];}
export function highlightOf(l: LanguageConfigJSON) {
  const base = MODES[l.syntaxHighlightMode ?? 'plain'] ?? MODES.plain; const h = l.highlight ?? {};
  return { keywords: [...new Set([...(h.keywords ?? base.keywords),...languageWords(l.id)])], lineComment: h.lineComment ?? base.lineComment, blockComment: h.blockComment ?? base.blockComment, strings: h.strings ?? base.strings, preprocessor: h.preprocessor ?? base.preprocessor };
}

export type Tok = { text: string; cls?: 'tk-c' | 'tk-s' | 'tk-n' | 'tk-k' | 'tk-p' | 'tk-f' };
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const cache = new WeakMap<LanguageConfigJSON, RegExp>();
const regexFor = (l: LanguageConfigJSON): RegExp => {
  const hit = cache.get(l); if (hit) return hit;
  const h = highlightOf(l); const parts: string[] = [];
  if (h.preprocessor) parts.push('(?<p>^\\s*#.*)');
  if (h.lineComment) parts.push(`(?<c>${esc(h.lineComment)}.*)`);
  if (h.blockComment) parts.push(`(?<c2>${esc(h.blockComment[0])}.*?(?:${esc(h.blockComment[1])}|$))`);
  if (h.strings.length) parts.push(`(?<s>${h.strings.map((q) => `${esc(q)}(?:[^${esc(q)}\\\\]|\\\\.)*(?:${esc(q)}|$)`).join('|')})`);
  parts.push('(?<n>\\b\\d+(?:\\.\\d+)?\\b)');
  if (h.keywords.length) {
    // Prefer the full token for Rust macro_rules! and Ruby defined?.
    const words=h.keywords.slice().sort((a,b)=>b.length-a.length).map(esc);
    parts.push('(?<k>(?<![\\w])(?:'+words.join('|')+')(?![\\w]))');
  }
  parts.push('(?<f>\\b[A-Za-z_]\\w*(?=\\())');
  const re = new RegExp(parts.join('|'), 'g'); cache.set(l, re); return re;
};

export function tokenize(line: string, l: LanguageConfigJSON): Tok[] {
  const re = regexFor(l); re.lastIndex = 0; const out: Tok[] = []; let at = 0;
  for (let m = re.exec(line); m; m = re.exec(line)) {
    if (m[0] === '') { re.lastIndex++; continue; }
    if (m.index > at) out.push({ text: line.slice(at, m.index) });
    const g = m.groups ?? {};
    out.push({ text: m[0], cls: g.p ? 'tk-p' : g.c || g.c2 ? 'tk-c' : g.s ? 'tk-s' : g.n ? 'tk-n' : g.k ? 'tk-k' : 'tk-f' });
    at = m.index + m[0].length;
  }
  if (at < line.length) out.push({ text: line.slice(at) });
  return out;
}
