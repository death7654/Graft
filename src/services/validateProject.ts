import type { Expr,Stmt } from '../types';
import {validPath} from './archive';
import type {SourceFile} from '../languages/project';

function fail():never {throw Error('Malformed or excessively nested block in the project.');}
const record=(x:unknown):x is Record<string,unknown>=>!!x && typeof x==='object' && !Array.isArray(x);
function strings(x:unknown) {
  if (!Array.isArray(x)||x.some(t=>typeof t!=='string')) fail();
}
function custom(node:Extract<Expr|Stmt,{k:'custom'}|{kind:'custom'}>,depth:number) {
  if (typeof node.block!=='string'||!record(node.fields)||!record(node.inputs)) fail();
  strings(Object.values(node.fields));
  for(const e of Object.values(node.inputs)) expr(e,depth+1);
}
function expr(e:Expr,depth:number) {
  if (!e || depth>128) fail();
  switch(e.k) {
    case 'num': if (!Number.isFinite(e.v)) fail(); break;
    case 'str': if (typeof e.v!=='string') fail(); break;
    case 'var': if (typeof e.n!=='string') fail(); break;
    case 'bin': case 'idx':
      if (e.k==='bin' && typeof e.op!=='string') fail();
      expr(e.a,depth+1); expr(e.b,depth+1); break;
    case 'len': case 'not': expr(e.a,depth+1); break;
    case 'custom': custom(e,depth); break;
    case 'call':
      if(typeof e.name!=='string'||!Array.isArray(e.args)) fail();
      e.args.forEach(x=>expr(x,depth+1)); break;
    default: fail();
  }
}
export function validateProgram(program:Stmt[],depth=0) {
  if(!Array.isArray(program)||depth>128) fail();
  for(const s of program) {
    if (!s || typeof s.id!=='string') fail();
    switch(s.kind) {
      case 'break': case 'continue': break;
      case 'set': case 'change': case 'push':
        if(typeof s.name!=='string') fail();
        expr(s.value,depth+1); break;
      case 'print': expr(s.value,depth+1); break;
      case 'return': if(s.value!==undefined) expr(s.value,depth+1); break;
      case 'if': case 'while':
        expr(s.cond,depth+1); validateProgram(s.body,depth+1);
        if(s.kind==='if'&&s.orelse!==undefined) validateProgram(s.orelse,depth+1);
        break;
      case 'repeat': expr(s.times,depth+1); validateProgram(s.body,depth+1); break;
      case 'for':
        if(typeof s.name!=='string') fail();
        expr(s.from,depth+1); expr(s.to,depth+1); validateProgram(s.body,depth+1); break;
      case 'function':
        if(typeof s.name!=='string') fail();
        strings(s.params); validateProgram(s.body,depth+1); break;
      case 'invoke':
        if(typeof s.name!=='string'||!Array.isArray(s.args)) fail();
        s.args.forEach(x=>expr(x,depth+1)); break;
      case 'custom':
        custom(s,depth);
        if (!record(s.bodies)) fail();
        for(const body of Object.values(s.bodies)) validateProgram(body,depth+1);
        break;
      default: fail();
    }
  }
}
export function validateFiles(files:SourceFile[]) {
  if (!Array.isArray(files)||!files.length) throw Error('Expected project files.');
  const names=new Set<string>();
  for (const f of files) {
    if (!f || typeof f.name!=='string' || !validPath(f.name) || names.has(f.name.toLowerCase()) ||
      (f.libs!==undefined && typeof f.libs!=='string') ||
      (f.original!==undefined && (!f.original || typeof f.original.path!=='string' || !validPath(f.original.path) ||
        typeof f.original.text!=='string'))) throw Error('Invalid or duplicate module or source path.');
    names.add(f.name.toLowerCase());
    validateProgram(f.program);
  }
}
