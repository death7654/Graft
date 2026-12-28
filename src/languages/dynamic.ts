import type { Node } from 'web-tree-sitter';
import type { LanguageConfigJSON, Stmt } from '../types';
import { walkStmts } from '../types/ast';
import { normalise, parseLines } from './parser';
import { checkModule, diagnostics, syntaxOf, treeOf, type SyntaxSession } from './syntax';

const BODIES = ['block', 'statement_block', 'compound_statement', 'class_body', 'field_declaration_list', 'declaration_list', 'switch_body'];
const DECL = /\b(?:let(?:\s+mut)?|const|var|local|int|long|short|char|float|double|bool|auto|unsigned|std::\w+(?:<[^>]*>)?)[\s*&]+([A-Za-z_]\w*)/g;
const MAIN = /^(int\s+main\s*\(|fn\s+main\s*\(|if\s+__name__\s*==)/;

/** Nearest statement bodies under a node, in source order. */
const bodiesOf = (n:Node,names:Set<string>):Node[] =>
  n.namedChildren.flatMap(c=>!c?[]:names.has(c.type)?[c]:bodiesOf(c,names));
const slots = (s: Stmt): Stmt[][] => {
  if (s.kind === 'if') { const e = s.orelse; return [s.body, ...(!e ? [] : e.length === 1 && e[0].kind === 'if' ? slots(e[0]) : [e])]; }
  if (s.kind === 'custom') return Object.values(s.bodies);
  return 'body' in s ? [s.body] : [];
};
const enc = (t: string) => t.replace(/\r?\n/g, '⏎');

export type SourceRange = { start:number; end:number; line:number; column:number };
export function parseCode(text: string, l: LanguageConfigJSON, ranges?: Map<string, SourceRange>, session?:SyntaxSession): { prog?: Stmt[]; error?: { line: number; msg: string } } {
  const src = text.replace(/\r/g, '');
  const spec = syntaxOf(l);
  const tree = treeOf(src, spec, session);
  const lineReader=(source=src,boundaries?:()=>number[])=>{
    const parsed=parseLines(source,l);
    // Preserve a valid compilation unit when a line template cannot lower it.
    // Keep the whole file in its original dialect so wrappers never get duplicated.
    if(parsed.error&&boundaries&&spec?.templateReader&&l.customBlocks?.some(d=>d.id==='native_unit')&&!src.includes('\u23ce')){
      const lines=boundaries();
      const rows=text.split('\n');
      const offsets=[0];
      for(const row of rows)offsets.push(offsets[offsets.length-1]+row.length+1);
      const starts=[1];
      for(const n of lines.slice(1))if(n>starts[starts.length-1]&&n<=rows.length&&starts.length<2000)starts.push(n);
      const prog=starts.map((line,i):Stmt=>{
        const start=offsets[line-1],end=i+1<starts.length?offsets[starts[i+1]-1]-1:text.length;
        const id='N'+line;
        ranges?.set(id,{start,end,line,column:1});
        return {id,kind:'custom',block:l.id+'.native_unit',fields:{code:enc(text.slice(start,end).replace(/\r/g,''))},inputs:{},bodies:{}};
      });
      return {prog};
    }
    if (ranges && parsed.prog) {
      const rows=text.split('\n');
      const offsets:number[]=[];
      let position=0;
      for(const row of rows) { offsets.push(position);position+=row.length+1; }
      walkStmts(parsed.prog,s=>{
        const i=Number(s.id.slice(1))-1;
        if(!/^L\d+$/.test(s.id)||rows[i]===undefined) return;
        const raw=rows[i].replace(/\r$/,'');
        const indent=raw.length-raw.trimStart().length;
        ranges.set(s.id,{start:offsets[i]+indent,end:offsets[i]+raw.length,line:i+1,column:indent+1});
      });
    }
    return parsed;
  };
  if (!tree || !spec) {
    const checked=checkModule(src,spec);
    const bad=checked?.diagnostics[0];
    if(bad)return {error:{line:bad.line,msg:'Syntax error at column '+bad.col+': '+bad.message}};
    return lineReader(checked?.source??src,checked?.statementLines?()=>checked.statementLines!:undefined);
  }
  try {
    const bad = diagnostics(src, spec, tree.rootNode)[0];
    if (bad) return { error: { line: bad.line, msg: 'Syntax error at column ' + bad.col + ': ' + bad.message } };
    if (spec.templateReader){
      // Preserve the pack's scaffold handling and stable line IDs. Only strip comments
      // identified by the parser, never comment-like text inside a string.
      const chunks:string[]=[];
      let from=0;
      for(const node of tree.rootNode.descendantsOfType(['comment','line_comment','block_comment'])){
        if(!node||node.startIndex<from)continue;
        chunks.push(src.slice(from,node.startIndex),node.text.replace(/[^\n]/g,' '));
        from=node.endIndex;
      }
      return lineReader(chunks.join('')+src.slice(from),()=>tree.rootNode.namedChildren.flatMap(n=>n?[n.startPosition.row+1]:[]));
    }
    if (!l.customBlocks?.some(d => d.dynamic)) return lineReader();
    if (!ranges) return convertTree(src,l,tree.rootNode);
    const offsets: number[] = [0];
    for (let i=0;i<text.length;i++) if (text[i]==='\n') offsets.push(i+1);
    return convertTree(src,l,tree.rootNode,(stmt,node) => {
      const a = node.startPosition, b = node.endPosition;
      if (!ranges.has(stmt.id)) ranges.set(stmt.id,{
        start: offsets[a.row]+a.column, end: offsets[b.row]+b.column, line:a.row+1, column:a.column+1,
      });
    });
  } finally { tree.delete(); }
}

function convertTree(src: string, l: LanguageConfigJSON, root: Node, record?: (s: Stmt, n: Node) => void) {
  const spec=syntaxOf(l);
  const bodyNodes=new Set(spec?.bodyNodes??BODIES);
  const entries=spec?.entryHeads?.map(head=>head.replace(/\s/g,''));
  let n = 0; const id = () => `D${++n}`;
  const declared = new Set<string>(); const dropped = new Map<Stmt, string>();
  const scaffold = new Set([...(l.prelude ?? []), ...(l.postlude ?? [])].map((x) => x.trim()));
  const cut = (from: number, to: number, col: number) => src.slice(from, to).replace(new RegExp(`\\n[ \\t]{0,${col}}`, 'g'), '\n').trim();
  const code = (t: string): Stmt => {
    for (const m of t.matchAll(DECL)) declared.add(m[1]);
    return { id: id(), kind: 'custom', block: `${l.id}.code`, fields: { code: enc(t) }, inputs: {}, bodies: {} };
  };
  /** Reads a statement header with the pack's templates; undefined when no ordinary block fits. */
  const read = (head: string, record = false): Stmt[] | undefined => {
    let lines = head;
    const fx = l.functions; const isReturn = /^return\b/.test(head);
    if (isReturn && fx) lines = `${fx.def.open.replace('{type}', fx.types?.int ?? '').replace('{name}', 'f').replace('{params}', fx.noParams ?? '')}\n${l.indent}${head}${fx.def.close ? `\n${fx.def.close}` : ''}`;
    const p = parseLines(lines, l, true, record).prog;
    if (!p) return undefined;
    const out = isReturn && p[0]?.kind === 'function' ? p[0].body : p;
    walkStmts(out, (s) => { s.id = id(); });
    return out;
  };

  // Array declarations the pack writes itself (C: "int a[256];" then "int a_len = 0;"), read as a group.
  const hoist = [l.typing?.hoist?.list ?? []].flat();
  const listLines = hoist.length > 1 ? hoist.map((h) => new RegExp(`^${h.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\\\[\d+\\\]/, '\\[(\\d+)\\]').replace('{name}', '(\\w+)').replace(/ /g, '\\s*')}$`)) : [];
  const room = Number(hoist[0]?.match(/\[(\d+)\]/)?.[1] ?? 0);
  const lists = new Set<string>(); const taken = new Set<number>();
  const listLine = (node: Node, one: string): Stmt[] | undefined => {
    for (const [i, re] of listLines.entries()) {
      const m = one.match(re); const name = m?.[1];
      if (!name || (i > 0 && !lists.has(name))) continue;
      const size = Number(m[2] ?? 0); const next = node.nextNamedSibling;
      if (i === 0 && listLines[1]?.exec(next?.text.trim() ?? '')?.[1] !== name) return [code(one)]; // hand-edited: keep as written
      // A size other than the usual one is kept on its own block.
      if (i === 0 && size !== room && next && listLines[1]?.exec(next.text.trim())?.[1] === name && l.customBlocks?.some((d) => d.id === 'arr_room')) {
        taken.add(next.startIndex); lists.add(name);
        return [{ id: id(), kind: 'custom', block: `${l.id}.arr_room`, fields: { name, size: String(size) }, inputs: {}, bodies: {} }];
      }
      if (i === 0 && size > room) continue;
      lists.add(name);
      const kept: Stmt = { id: id(), kind: 'custom', block: `${l.id}.code`, fields: { code: enc(one) }, inputs: {}, bodies: {} };
      dropped.set(kept, name); // removed later if a block uses the array
      return [kept];
    }
    return undefined;
  };

  const imp = l.customBlocks?.find((d) => d.import);
  const impLine = imp && new RegExp(`^${imp.code.open.split('{lib}').map((x) => x.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&')).reduce((a, b, i) => `${a}${i === 1 ? '([\\w./:-]+)' : '\\1'}${b}`)}$`);

  const convert = (node: Node): Stmt[] => {
    const result = convertNode(node);
    if (record) for (const s of result) record(s,node);
    return result;
  };
  const convertNode = (node: Node): Stmt[] => {
    if (taken.has(node.startIndex)) return [];
    const col = node.startPosition.column; const semi = node.nextSibling?.type === ';' ? ';' : '';
    const whole = cut(node.startIndex, node.endIndex, col) + semi;
    if (node.type.includes('comment')) return [code(whole)];
    // Class members have class scope. Keep constructors, templates and
    // qualifiers intact instead of inferring them as variables in main().
    if (node.type === 'class_specifier' && l.customBlocks?.some(d => d.id === 'class_def')) {
      const name = node.childForFieldName('name')?.text;
      const body = node.childForFieldName('body');
      const base = /^class\s+\w+\s*:\s*public\s+([A-Za-z_]\w*)\s*\{/.exec(whole)?.[1];
      const supports=(id:string)=>l.customBlocks?.some(d=>d.id===id);
      if (!name || !body || !(base && supports('derived_class') || /^class\s+\w+\s*\{/.test(whole))) return [code(whole)];
      const members: Stmt[] = [];
      for (const field of body.namedChildren) {
        if (!field) continue;
        const raw = field.text + (field.nextSibling?.type === ':' ? ':' : '');
        const methodBody = field.childForFieldName('body');
        if (field.type === 'function_definition' && methodBody?.type === 'compound_statement') {
          const signature = src.slice(field.startIndex, methodBody.startIndex).trim();
          const simple=signature.replace(/\s/g,'');
          const kind=simple===name+'()' && supports('default_constructor')?'default_constructor':
            simple==='~'+name+'()' && supports('destructor')?'destructor':'method';
          members.push({ id: id(), kind: 'custom', block: l.id + '.'+kind, fields: kind==='method'?{signature}:{name}, inputs: {},
            bodies: { body: methodBody.namedChildren.flatMap(child => child ? convert(child) : []) } });
        } else {
          const member = read(raw,true)?.[0];
          members.push(member?.kind === 'custom' && /\.(access|member|alias_type)$/.test(member.block) ? member : code(raw));
        }
      }
      return [{ id: id(), kind: 'custom', block: l.id + (base?'.derived_class':'.class_def'), fields: base?{name,base}:{name}, inputs: {}, bodies: { body: members } }];
    }
    const blocks = bodiesOf(node,bodyNodes);
    const kids = (b: Node) => b.namedChildren.flatMap((c) => (c ? convert(c) : []));
    if (!blocks.length) {
      const one = whole.replace(/\s*\n\s*/g, ' ');
      if (scaffold.has(one)) return [];
      const lib = impLine?.exec(one)?.[1];
      if (imp && lib) return [{ id: id(), kind: 'custom', block: `${l.id}.${imp.id}`, fields: { lib }, inputs: {}, bodies: {} }];
      const list = listLine(node, one);
      if (list) return list;
      // "int a[256] = {1, 2}; int a_len = ...;" is one array block written as two statements
      const next = node.nextNamedSibling;
      if (next && /^int \w+\[\d+\]\s*=/.test(one)) {
        const pair = read(`${one} ${next.text}`);
        if (pair?.length === 1 && pair[0].kind === 'custom') { taken.add(next.startIndex); return pair; }
      }
      const got = read(one, node.type === 'field_declaration') ?? (one.endsWith(';') ? undefined : read(`${one};`));
      if (!got || got.length > 1) return [code(whole)];
      const s = got[0];
      if (!s) { // a line the generator writes itself: scaffolding, or a declaration it may recreate
        const kept = code(whole); const name = [...one.matchAll(DECL)][0]?.[1];
        if (name) { declared.delete(name); dropped.set(kept, name); }
        return [kept];
      }
      if ('name' in s && declared.has(s.name)) return [code(whole)];
      return [s];
    }
    const braces = blocks[0].text.startsWith('{');
    let at = node.startIndex;
    const heads = blocks.map((b) => {
      const h = cut(at, b.startIndex, col).replace(/\n\s*(?=$)/, '');
      at = braces ? b.endIndex - 1 : b.endIndex;
      return braces ? `${h.replace(/\n\s*/g, ' ')}${h ? ' ' : ''}{` : h;
    });
    const tail = cut(at, node.endIndex, col) + semi;
    if (entries?entries.some(prefix=>heads[0].replace(/\s/g,'').startsWith(prefix)):MAIN.test(heads[0])) return blocks.flatMap(kids);
    const bodies = blocks.map(kids);
    const got = read([...heads.map((h) => h.replace(/\s*\n\s*/g, ' ')), tail].join('\n'));
    const s = got?.length === 1 ? got[0] : undefined;
    const into = s ? slots(s) : [];
    const dynamicInside = s?.kind === 'function' && l.functions?.types && bodies.some((b) => JSON.stringify(b).includes(`"${l.id}.code"`));
    if (s && into.length === bodies.length && !('name' in s && s.kind !== 'function' && declared.has(s.name)) && !dynamicInside) {
      into.forEach((slot, i) => slot.push(...bodies[i]));
      return [s];
    }
    return bodies.map((body, i): Stmt => ({ id: id(), kind: 'custom', block: `${l.id}.wrap`, fields: { head: enc(heads[i]), tail: i === bodies.length - 1 ? enc(tail) : '' }, inputs: {}, bodies: { body } }));
  };

  const prog = root.namedChildren.flatMap((c) => (c ? convert(c) : []));
  const bound = new Set<string>();
  walkStmts(prog, (s) => { if ('name' in s) bound.add(s.name); });
  const prune = (ss: Stmt[]): Stmt[] => ss.filter((s) => !bound.has(dropped.get(s) ?? '')).map((s) => {
    slots(s).forEach((b) => b.splice(0, b.length, ...prune(b)));
    return s;
  });
  return { prog: normalise(prune(prog), l) };
}
