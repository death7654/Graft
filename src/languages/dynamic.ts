import {blockRegistry} from './contracts';
import {codeOnly,isComment,nextCode} from './comments';
import {parseVector} from './modules/rust/typeBlocks';
import type { Node } from 'web-tree-sitter';
import type { LanguageConfigJSON, Stmt } from '../types';
import { walkStmts } from '../types/ast';
import { normalise, lowerLines } from './parser';
import { checkModule, diagnostics, grammarLoadIssue, syntaxOf, treeOf, type SyntaxSession } from './syntax';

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
import {presence,nodeName,type ParseOptions} from './presence';
import type {CheckedSource} from './syntax';
import type {Tree} from 'web-tree-sitter';

type Lowered={prog?:Stmt[];error?:{line:number;msg:string}};
export function parseCode(text:string,l:LanguageConfigJSON,ranges?:Map<string,SourceRange>,session?:SyntaxSession,options:ParseOptions={},capture?:(root:Node)=>void,compilerCapture?:import('./syntax').CompilerCapture,captureSource?:(code:string)=>void) {
  if(l.contractBase&&blockRegistry.get(l.contractBase)&&!blockRegistry.get(l.id)&&blockRegistry.get(l.contractBase)?.grammar===syntaxOf(l)?.grammar){
    blockRegistry.bindDialect(l.id,l.contractBase);
  }
  const spec=syntaxOf(l);
  let tree:Tree|null=null;
  try{
    tree=treeOf(text,spec,session);
    if(tree&&capture)capture(tree.rootNode);
    const checked=tree?undefined:checkModule(text,spec,options.path,compilerCapture);
    const bad=tree&&spec?diagnostics(text,spec,tree.rootNode)[0]:checked?.diagnostics[0];
    const message=bad?'Syntax error at column '+bad.col+': '+bad.message:undefined;
    const report=presence(text,l.id,options,tree?.rootNode,checked?.matches,message);
    const issue=grammarLoadIssue(spec?.grammar??l.id);
    if(issue&&!tree)report.diagnostics.unshift('Grammar unavailable: '+issue);
    let parsed:Lowered;
    try{parsed=bad?{error:{line:bad.line,msg:message!}}:lower(text,l,ranges,tree,checked,captureSource);}
    catch(err){parsed={error:{line:1,msg:String(err)}};}
    // Native chunks keep their source order, including exports and decorators.
    if(parsed.prog?.some(s=>s.kind==='custom'&&s.block===l.id+'.native_unit')){
      const starts=new Set(report.udf_block_threads.map(t=>t.blocks[0].span.start.line));
      for(const s of parsed.prog)if(s.kind==='custom'&&s.block===l.id+'.native_unit')
        s.sourceScope=starts.has(Number(s.id.slice(1)))?'definition':'file';
    }
    if(parsed.error&&!bad)report.diagnostics.push(parsed.error.msg);
    if(!parsed.prog?.length&&!parsed.error&&!report.diagnostics.length)
      report.diagnostics.push('No editable statements in this source');
    if(options.strict_manifest&&(report.missing_required.length||(issue&&!tree)))
      return {prog:undefined,error:{line:1,msg:report.diagnostics.join(' / ')},report};
    return {...parsed,report};
  }catch(error){
    const msg=String(error);
    return {prog:undefined,error:{line:1,msg},report:presence(text,l.id,options,undefined,undefined,msg)};
  }finally{tree?.delete();}
}

function lower(text:string,l:LanguageConfigJSON,ranges:Map<string,SourceRange>|undefined,tree:Tree|null,checked?:CheckedSource,captureSource?:(code:string)=>void):Lowered {
  const src=tree?codeOnly(text,tree.rootNode):checked?.source??text;
  captureSource?.(src);
  const spec=syntaxOf(l);
  const lineReader=(source=src,boundaries?:()=>number[])=>{
    const ends=new Map<string,number>();
    const parsed=lowerLines(source.replace(/\r/g,''),l,false,false,ends);
    // Preserve a valid compilation unit when a line template cannot lower it.
    // Keep the whole file in its original dialect so wrappers never get duplicated.
    if(parsed.error&&boundaries&&spec?.templateReader&&l.customBlocks?.some(d=>d.id==='native_unit')&&!src.includes('\u23ce')){
      const lines=boundaries();
      const rows=text.split('\n');
      const offsets=[0];
      for(const row of rows)offsets.push(offsets[offsets.length-1]+row.length+1);
      const starts=[1];
      for(const n of lines.slice(1))if(n>starts[starts.length-1]&&n<=rows.length&&starts.length<2000)starts.push(n);
      const boundariesSet=new Set(lines);
      const prog=starts.map((line,i):Stmt=>{
        const start=offsets[line-1],end=i+1<starts.length?offsets[starts[i+1]-1]-1:text.length;
        const id='N'+line;
        // Compiler-delimited, single-declaration constants can use the normal
        // assignment block even when adjacent declarations need native syntax.
        if(l.id==='typescript'&&checked&&boundariesSet.has(line)){
          const constant=/^([ \t]*)const[ \t]+([A-Za-z_]\w*)[ \t]*=[ \t]*(-?(?:0|[1-9]\d*))[ \t]*;\s*$/.exec(source.slice(start,end));
          if(constant&&Number.isSafeInteger(Number(constant[3]))){
            const indent=constant[1].length;
            const stop=start+rows[line-1].replace(/\r$/,'').length;
            ranges?.set(id,{start:start+indent,end:stop,line,column:indent+1});
            return {id,kind:'set',name:constant[2],value:{k:'num',v:Number(constant[3])},sourceScope:'file'};
          }
        }
        ranges?.set(id,{start,end,line,column:1});
        return {id,kind:'custom',block:l.id+'.native_unit',fields:{code:enc(source.slice(start,end).replace(/\r/g,''))},inputs:{},bodies:{}};
      });
      return {prog:prog.filter(s=>s.kind!=='custom'||s.fields.code.replace(/\u23ce/g,'').trim())};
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
        const last=ends.get(s.id)??i;
        ranges.set(s.id,{start:offsets[i]+indent,end:offsets[last]+rows[last].replace(/\r$/,'').length,line:i+1,column:indent+1});
      });
    }
    return parsed;
  };
  if (!tree || !spec) {
    return lineReader(src,checked?.statementLines?()=>checked.statementLines!:undefined);
  }
  {
    if (spec.templateReader){
      return lineReader(src,()=>tree.rootNode.namedChildren.flatMap(n=>n&&!isComment(n)?[n.startPosition.row+1]:[]));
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
  }
}

function convertTree(src: string, l: LanguageConfigJSON, root: Node, record?: (s: Stmt, n: Node) => void) {
  const spec=syntaxOf(l);
  const bodyNodes=new Set(spec?.bodyNodes??BODIES);
  const compiled=['rust','c','cpp'].includes(l.id);
  const isEntry=(n:Node)=>compiled&&n.parent?.id===root.id&&
    (n.type==='function_definition'||n.type==='function_item')&&nodeName(n)==='main';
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
    const p = lowerLines(lines, l, true, record).prog;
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
      const size = Number(m[2] ?? 0); const next = nextCode(node);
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
    if(isComment(node))return [];
    const result = convertNode(node);
    if (record) for (const s of result) record(s,node);
    return result;
  };
  const convertNode = (node: Node): Stmt[] => {
    if (taken.has(node.startIndex)) return [];
    const col = node.startPosition.column; const semi = node.nextSibling?.type === ';' ? ';' : '';
    const whole = cut(node.startIndex, node.endIndex, col) + semi;
    if(!whole.trim())return [];
    if(l.id==='cpp'&&node.type==='template_declaration'&&l.customBlocks?.some(d=>d.id==='generic_function')){
      const fn=node.lastNamedChild;
      const body=fn?.type==='function_definition'?fn.childForFieldName('body'):null;
      if(body){
        const head=src.slice(node.startIndex,body.startIndex).trim();
        const signature=/^template\s*<\s*typename\s+([A-Za-z_]\w*)\s*>\s*\1\s+([A-Za-z_]\w*)\s*\(\s*\1\s+([A-Za-z_]\w*)\s*\)$/.exec(head);
        if(signature){
          const [,type,name,argument]=signature;
          return [{id:id(),kind:'custom',block:'cpp.generic_function',fields:{type,name,argument},
            inputs:{},bodies:{body:body.namedChildren.flatMap(child=>child?convert(child):[])}}];
        }
      }
    }
    // The template reader skips includes. Keep local headers at file scope
    // so that regenerating an imported entry still pulls in their definitions.
    if((l.id==='cpp'||l.id==='c')&&node.type==='preproc_include'&&/^#\s*include\s*"/.test(whole))
      return [code(whole)];
    // Only fold the complete generated initializer. An unrelated loop stays control flow.
    if((l.id==='c'&&/^int\s+\w+\[\d+\s*\+\s*256\];/.test(whole))||
       (l.id==='lua'&&/^local\s+\w+\s*=\s*\{\s*\}$/.test(whole))){
      const next=nextCode(node);
      const last=l.id==='c'&&next?nextCode(next):next;
      if(next&&last){
        const combined=src.slice(node.startIndex,last.endIndex);
        const init=read(combined);
        if(init?.length===1&&init[0].kind==='custom'&&init[0].block===l.id+'.repeat_array'&&
          (l.id!=='c'||combined.startsWith('int '+init[0].fields.name+'['+init[0].fields.count+' + 256]'))){
          taken.add(next.startIndex);taken.add(last.startIndex);
          return init;
        }
      }
    }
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
        if (!field||isComment(field)) continue;
        const raw = src.slice(field.startIndex,field.endIndex) + (field.nextSibling?.type === ':' ? ':' : '');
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
      if(l.id==='rust'&&node.type==='let_declaration'&&l.customBlocks?.some(d=>d.id==='typed_vec')){
        const type=node.childForFieldName('type');
        const value=node.childForFieldName('value');
        const name=node.childForFieldName('pattern');
        if(type?.type==='generic_type'&&name?.type==='identifier'&&/^let\s+mut\s+/.test(one)&&
          /^Vec::new\(\)$/.test(value?.text.replace(/\s/g,'')??'')){
          const vectorType=type.text.replace(/\s/g,'');
          if(parseVector(type.text)&&vectorType!=='Vec<i64>'){
            return [{id:id(),kind:'custom',block:'rust.typed_vec',fields:{name:name.text,vectorType},inputs:{},bodies:{}}];
          }
        }
      }
      const list = listLine(node, one);
      if (list) return list;
      // "int a[256] = {1, 2}; int a_len = ...;" is one array block written as two statements
      const next = nextCode(node);
      if (next && /^int \w+\[\d+\]\s*=/.test(one)) {
        const pair = read(`${one} ${src.slice(next.startIndex,next.endIndex)}`);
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
    if (compiled?isEntry(node):node.parent?.id===root.id&&(entries?entries.some(prefix=>heads[0].replace(/\s/g,'').startsWith(prefix)):MAIN.test(heads[0]))) return blocks.flatMap(kids);
    const bodies = blocks.map(kids);
    // Methods, generics and where clauses retain their original container.
    if(l.id==='rust'&&node.type==='function_item'&&node.parent?.id===root.id&&bodies.length===1){
      const signature=heads[0].trim().match(/^(pub(?:\s*\([^)]*\))?)\s+fn\s+(\w+)\s*\(([\s\S]*)\)\s*(?:->\s*([^{}]+?))?\s*\{$/);
      const parameters=node.childForFieldName('parameters');
      if(signature&&parameters&&parameters.namedChildren.every(p=>p?.type==='parameter'&&p.childForFieldName('pattern')?.type==='identifier')){
        const [,visibility,name,raw,result='']=signature;
        const params=parameters.namedChildren.map(p=>p!.childForFieldName('pattern')!.text);
        return [{id:id(),kind:'function',name,params,body:bodies[0],
          rust:{visibility,parameters:raw.replace(/\s+/g,' '),result:result.trim()}}];
      }
    }
    if(l.id==='rust'&&node.type==='function_item'&&/^fn\s+\w+\s*\(\s*\)\s*\{$/.test(heads[0])&&bodies.length===1)
      return [{id:id(),kind:'function',name:nodeName(node)!,params:[],body:bodies[0]}];
    const got = read([...heads.map((h) => h.replace(/\s*\n\s*/g, ' ')), tail].join('\n'));
    const s = got?.length === 1 ? got[0] : undefined;
    const into = s ? slots(s) : [];
    const dynamicInside = s?.kind === 'function' && l.functions?.types && bodies.some((b) => JSON.stringify(b).includes(`"${l.id}.code"`));
    if (s && into.length === bodies.length && !('name' in s && s.kind !== 'function' && declared.has(s.name)) && !dynamicInside) {
      // Lua's generated continue target belongs to the loop close template.
      // Preserve arbitrary labels and labels inside unrecognized containers.
      if(l.id==='lua'&&(s.kind==='repeat'||s.kind==='for'||s.kind==='while')&&
        l.templates[s.kind]?.close==='::graft_continue:: end'&&bodies.length===1){
        const last=bodies[0][bodies[0].length-1];
        if(last?.kind==='custom'&&last.block==='lua.code'&&last.fields.code==='::graft_continue::'&&
          blocks[0].lastNamedChild?.type==='label_statement')bodies[0].pop();
      }
      into.forEach((slot, i) => slot.push(...bodies[i]));
      return [s];
    }
    return bodies.map((body, i): Stmt => ({ id: id(), kind: 'custom', block: `${l.id}.wrap`, fields: { head: enc(heads[i]), tail: i === bodies.length - 1 ? enc(tail) : '' }, inputs: {}, bodies: { body } }));
  };

  const prog = root.namedChildren.flatMap(c=>{
    if(!c)return [];
    const statements=convert(c);
    if(isEntry(c))return statements;
    // Preserve source boundaries even when a signature requires native blocks.
    const definition=['function_item','function_definition','function_declaration','generator_function_declaration','decorated_definition'].includes(c.type)||
      (c.type==='template_declaration'&&c.lastNamedChild?.type==='function_definition')||
      (c.type==='export_statement'&&c.namedChildren.some(n=>n?.type==='function_declaration'));
    for(const s of statements){
      if(s.kind==='function')continue;
      if(definition&&s.kind==='custom')s.sourceScope='definition';
      else if(compiled&&(s.kind==='custom'||s.kind==='set'))s.sourceScope='file';
    }
    return statements;
  });
  const bound = new Set<string>();
  walkStmts(prog, (s) => { if ('name' in s) bound.add(s.name); });
  const prune = (ss: Stmt[]): Stmt[] => ss.filter((s) => !bound.has(dropped.get(s) ?? '')).map((s) => {
    slots(s).forEach((b) => b.splice(0, b.length, ...prune(b)));
    return s;
  });
  return { prog: normalise(prune(prog), l) };
}
