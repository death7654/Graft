import { Language, Parser, type Node } from 'web-tree-sitter';
import type { LanguageConfigJSON, SyntaxSpec } from '../types';

export interface Diagnostic { line: number; col: number; message: string }
const grammars = new Map<string, Language>();
let parser: Parser | undefined;
/** Used for older packs that have no "syntax" section. */
const BY_EXT: Record<string, string> = { py: 'python', js: 'javascript', c: 'c', cpp: 'cpp', lua: 'lua', rs: 'rust' };

export async function initSyntax(runtime: string | undefined, files: Record<string, string | Uint8Array>) {
  await Parser.init(runtime ? { locateFile: () => runtime } : undefined);
  parser = new Parser();
  for (const [name, file] of Object.entries(files)) {
    try { grammars.set(name, await Language.load(file)); } catch (e) { console.error(`Grammar ${name} failed to load`, e); }
  }
}

export const syntaxOf = (l: LanguageConfigJSON): SyntaxSpec | undefined =>
  l.syntax ?? (BY_EXT[l.fileExtension] ? { grammar: BY_EXT[l.fileExtension] } : undefined);

/** Python-style indentation, which the grammar alone is too forgiving about. */
function indentation(code: string): Diagnostic[] {
  const out: Diagnostic[] = []; const stack = [0];
  let depth = 0, quote = '', opener = false, joined = false;
  code.split('\n').forEach((raw, n) => {
    const text = raw.replace(/\r$/, ''); const starts = !quote && !depth && !joined;
    let bare = '';
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quote) { if (c === '\\') i++; else if (text.startsWith(quote, i)) { i += quote.length - 1; quote = ''; bare += '"'; } continue; }
      if (c === '#') break;
      if (c === '"' || c === "'") { quote = text.startsWith(c.repeat(3), i) ? c.repeat(3) : c; i += quote.length - 1; continue; }
      if ('([{'.includes(c)) depth++; else if (')]}'.includes(c)) depth = Math.max(0, depth - 1);
      bare += c;
    }
    if (quote.length === 1 && !text.endsWith('\\')) quote = '';
    if (starts && text.trim() && !text.trim().startsWith('#')) {
      const col = text.length - text.trimStart().length; const top = stack[stack.length - 1];
      const add = (message: string) => out.push({ line: n + 1, col: col + 1, message });
      if (opener) { if (col > top) stack.push(col); else add('Expected an indented block'); }
      else if (col > top) add('Unexpected indent');
      else { while (col < stack[stack.length - 1]) stack.pop(); if (col !== stack[stack.length - 1]) add('Unindent does not match any outer level'); }
    }
    joined = !quote && bare.trimEnd().endsWith('\\');
    if (!depth && !quote && !joined && bare.trim()) opener = bare.trimEnd().endsWith(':');
  });
  return out;
}

export function treeOf(code: string, spec: SyntaxSpec | undefined) {
  const grammar = spec && grammars.get(spec.grammar);
  if (!parser || !grammar) return null;
  parser.setLanguage(grammar);
  return parser.parse(code);
}

/** Full-grammar syntax check. Returns [] when the code is fine or no grammar is available. */
export function checkSyntax(code: string, spec: SyntaxSpec | undefined): Diagnostic[] {
  const grammar = spec && grammars.get(spec.grammar);
  if (!parser || !spec || !grammar) return [];
  parser.setLanguage(grammar);
  const tree = parser.parse(code); if (!tree) return [];
  const out: Diagnostic[] = spec.indentation ? indentation(code) : [];
  const visit = (n: Node, parents: string[]) => {
    const at = (message: string) => out.push({ line: n.startPosition.row + 1, col: n.startPosition.column + 1, message });
    if (n.isMissing) return at(`Expected "${n.type}"`);
    if (n.isError) return at(`Syntax error near "${n.text.trim().split('\n')[0].slice(0, 20)}"`);
    for (const r of spec.rules ?? []) {
      if (r.node !== n.type) continue;
      let ok = false;
      if (r.within) for (let i = parents.length - 1; i >= 0 && !ok; i--) ok = r.within.includes(parents[i]);
      if (!ok) at(r.message);
    }
    for (const c of n.children) if (c) visit(c, [...parents, n.type]);
  };
  visit(tree.rootNode, []);
  tree.delete();
  return out.sort((a, b) => a.line - b.line || a.col - b.col).slice(0, 20);
}
