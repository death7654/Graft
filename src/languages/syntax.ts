import { Language, Parser, type Tree, type Node } from 'web-tree-sitter';
import {BUILTIN} from './builtin';
import {blockRegistry} from './contracts';
import type { LanguageConfigJSON, SyntaxSpec } from '../types';

export interface Diagnostic { line: number; col: number; message: string }
export interface CheckedSource { matches?:import('./presence').Match[]; diagnostics:Diagnostic[]; source?:string; statementLines?:number[] }
// A compiler can stream preorder nodes while it walks its own AST. The receiver
// returns the index to use as the parent of subsequent children.
export type CompilerCapture=(kind:string,parent:number,start:number,end:number)=>number;
export type Checker=(source:string,path?:string,capture?:CompilerCapture)=>CheckedSource;
export type GrammarProvider={wasm:string}|{kind:'structural'|'compiler'|'parser';load:()=>Promise<Checker>};
const checkers=new Map<string,{kind:'structural'|'compiler'|'parser';check:Checker}>();
export function registerChecker(id:string,kind:'structural'|'compiler'|'parser',check:Checker){
  checkers.set(id,{kind,check});
  changedBinding(id);
}
export function checkModule(source:string,spec?:SyntaxSpec,path?:string,capture?:CompilerCapture){
  return spec&&checkers.get(spec.grammar)?.check(source,path,capture);
}
const grammars = new Map<string, Language>();
let parser: Parser | undefined;
/** Used for older packs that have no "syntax" section. */
const byExtension=new Map<string,string>();
for(const pack of BUILTIN)if(pack.syntax){
  for(const ext of [pack.fileExtension,...pack.extensions??[]]){
    const key=ext.toLowerCase();
    if(!byExtension.has(key))byExtension.set(key,pack.syntax.grammar);
  }
}

const failures=new Map<string,string>();
// Two revisions of a provider can have the same grammar kind.
const bindings=new Map<string,object>();
function changedBinding(id:string){bindings.set(id,{});}
export function grammarBinding(pack:LanguageConfigJSON){
  return bindings.get(syntaxOf(pack)?.grammar??pack.id);
}
export function grammarLoadIssue(id:string){return failures.get(id);}
export function clearGrammarIssue(id:string){if(failures.delete(id))changedBinding(id);}
export function recordGrammarFailure(id:string,error:unknown){
  failures.set(id,error instanceof Error?error.message:String(error));
  if(!grammars.has(id))changedBinding(id);
  console.error('Grammar unavailable: '+id,error);
}
export async function initSyntax(runtime: string | undefined, files: Record<string, string | Uint8Array>) {
  if(!parser){
    await Parser.init(runtime ? { locateFile: () => runtime } : undefined);
    parser = new Parser();
  }
  const initialized:string[]=[];
  for (const [name, file] of Object.entries(files)) {
    try {
      const language=await Language.load(file);
      const contracts=blockRegistry.all().filter(m=>m.grammar===name);
      if(contracts.length){
        const names=namedKinds(language);
        for(const m of contracts){
          const specs=[...m.required_blocks,...m.custom_block_specs,...m.feature_specs];
          const kinds=new Set([...specs.flatMap(s=>s.node_kinds),...m.call_kinds]);
          const missing=[...kinds].filter(kind=>!names.has(kind));
          if(missing.length)throw Error(m.language_id+' missing grammar nodes: '+missing.join(', '));
        }
      }
      parser.setLanguage(language); // Verify ABI before publishing it to the registry.
      grammars.set(name,language);
      changedBinding(name);
      clearGrammarIssue(name);
      initialized.push(name);
    } catch (e) { recordGrammarFailure(name,e); }
  }
  return initialized;
}

export function syntaxOf(l:LanguageConfigJSON):SyntaxSpec|undefined{
  const grammar=byExtension.get(l.fileExtension.toLowerCase());
  return l.syntax??(grammar?{grammar}:undefined);
}

export function grammarKinds(id:string){
  const language=grammars.get(id);
  return language?namedKinds(language):undefined;
}
function namedKinds(language:Language){
  const names=new Set<string>();
  for(let i=0;i<language.nodeTypeCount;i++){
    const name=language.nodeTypeForId(i);
    if(name&&language.nodeTypeIsNamed(i))names.add(name);
  }
  return names;
}
export function grammarKind(l:LanguageConfigJSON){
  const id=syntaxOf(l)?.grammar;
  return !id?'templates':grammars.has(id)?'tree-sitter':checkers.get(id)?.kind??'unavailable';
}
export function hasGrammar(l: LanguageConfigJSON) {
  const kind=grammarKind(l);
  return kind!=='templates'&&kind!=='unavailable';
}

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

// The WASM binding uses UTF-16 offsets, matching JS strings and editor positions.
function point(text:string,end:number) {
  let row=0,start=0;
  for(let i=0;i<end;i++) if(text.charCodeAt(i)===10){row++;start=i+1;}
  return {row,column:end-start};
}
function changedSpan(a:string,b:string) {
  let startIndex=0, oldEndIndex=a.length, newEndIndex=b.length;
  while(startIndex<Math.min(oldEndIndex,newEndIndex)&&a[startIndex]===b[startIndex])startIndex++;
  // Avoid splitting a surrogate pair at either edge.
  if(startIndex && /[\uD800-\uDBFF]/.test(a[startIndex-1]))startIndex--;
  while(oldEndIndex>startIndex&&newEndIndex>startIndex&&a[oldEndIndex-1]===b[newEndIndex-1]){
    oldEndIndex--;newEndIndex--;
  }
  if(oldEndIndex<a.length&&/[\uDC00-\uDFFF]/.test(a[oldEndIndex])){oldEndIndex++;newEndIndex++;}
  return {startIndex,oldEndIndex,newEndIndex,startPosition:point(a,startIndex),
    oldEndPosition:point(a,oldEndIndex),newEndPosition:point(b,newEndIndex)};
}

/** Own one tree per editing session. Callers own and release the returned copy. */
export class SyntaxSession {
  private previous?: {grammar:Language;code:string;tree:Tree};
  get retained(){return !!this.previous;}
  dispose(){
    this.previous?.tree.delete();
    this.previous=undefined;
  }
  parse(parser:Parser,grammar:Language,code:string){
    const last=this.previous;
    if(last?.grammar===grammar&&code===last.code)return last.tree.copy();
    let tree:Tree|null;
    try {
      if(last?.grammar===grammar){
        last.tree.edit(changedSpan(last.code,code));
        tree=parser.parse(code,last.tree);
      } else tree=parser.parse(code);
    } finally {this.dispose();}
    if(!tree)return null;
    this.previous={grammar,code,tree};
    return tree.copy();
  }
}

export function treeOf(code: string, spec: SyntaxSpec | undefined, session?:SyntaxSession) {
  const grammar = spec && grammars.get(spec.grammar);
  if (!parser || !grammar) return null;
  parser.setLanguage(grammar);
  return session ? session.parse(parser,grammar,code) : parser.parse(code);
}

/** Full-grammar syntax check. Returns [] when the code is fine or no grammar is available. */
export function checkSyntax(code: string, spec: SyntaxSpec | undefined): Diagnostic[] {
  const tree = treeOf(code, spec);
  if (!tree || !spec) return checkModule(code,spec)?.diagnostics??[];
  try { return diagnostics(code, spec, tree.rootNode); }
  finally { tree.delete(); }
}

export function diagnostics(code: string, spec: SyntaxSpec, root: Node): Diagnostic[] {
  const out: Diagnostic[] = spec.indentation ? indentation(code) : [];
  const visit = (n: Node, parents: string[]) => {
    const at = (message: string) => out.push({ line: n.startPosition.row + 1, col: n.startPosition.column + 1, message });
    if (n.isMissing) {
      const pos=n.type==='end'&&n.parent?n.parent.startPosition:n.startPosition;
      out.push({line:pos.row+1,col:pos.column+1,message:'Expected "'+n.type+'"'});
      return;
    }
    if (n.isError) return at(`Syntax error near "${n.text.trim().split('\n')[0].slice(0, 20)}"`);
    // Some grammars recover with a hidden missing token under an empty named node.
    if (n.hasError && !n.childCount && n.startIndex===n.endIndex) return at('Expected '+n.type);
    for (const r of spec.rules ?? []) {
      if (r.node !== n.type || (r.text!==undefined&&r.text!==n.text) ||
          (r.parent!==undefined&&r.parent!==parents[parents.length-1])) continue;
      let ok = false;
      if (r.within) for (let i = parents.length - 1; i >= 0 && !ok; i--) ok = r.within.includes(parents[i]);
      if (!ok) at(r.message);
    }
    parents.push(n.type);
    for (const c of n.children) if (c) visit(c, parents);
    parents.pop();
  };
  visit(root, []);
  return out.sort((a, b) => a.line - b.line || a.col - b.col).slice(0, 20);
}
