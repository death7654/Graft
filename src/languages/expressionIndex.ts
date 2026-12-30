import {implicitOrigin} from './implicitOperands';
import {spanLookup} from './spanLookup';
import type {Expr,Stmt,LanguageConfigJSON} from '../types';
import {exprsOf,subExprs,subBlocks} from '../types/ast';
import type {ConcreteNode,Span,Occurrence} from './sourceIR';

export type ExpressionSite={
  id:string; owner:string; expression:Expr; span:Span; token?:Span;
};
type Atom={value:string|number;expr?:Expr;operator?:boolean};
const binary=new Set(['+','-','*','/','%','==','!=','<','>','<=','>=','and','or']);
export function operatorToken(op:string,ops?:Record<string,string>){
  if(!binary.has(op))return;
  return ops?.[op]??op;
}

// The patcher and the index must agree about the order of declaration names and operands.
type ValueHead={name:string;token:string;call:boolean};
const headCache=new WeakMap<LanguageConfigJSON,Map<string,ValueHead>>();
function valueHeads(pack:LanguageConfigJSON){
  const cached=headCache.get(pack);
  if(cached)return cached;
  const heads=new Map<string,ValueHead>();
  for(const def of pack.customBlocks??[]){
    if(def.shape!=='value')continue;
    const matched=/^([A-Za-z_]\w*(?:(?:\.|::)[A-Za-z_]\w*)*)(\((?:\{\w+\}(?:,\s*)?)*\))?$/.exec(def.code.open);
    if(!matched)continue;
    const name=matched[1];
    heads.set(pack.id+'.'+def.id,{name,token:name.split(/\.|::/).pop()!,call:!!matched[2]});
  }
  headCache.set(pack,heads);
  return heads;
}

export function atoms(s:Stmt,indexBase=0,heads?:Map<string,ValueHead>){
  const result:Atom[]=[];
  if('name' in s)result.push({value:s.name});
  if(s.kind==='function')for(const value of s.params)result.push({value});
  function visit(expr:Expr){
    switch(expr.k){
      case 'custom':{
        const head=heads?.get(expr.block);
        if(head)result.push({value:head.token,expr});
        break;
      }
      case 'idx':
        visit(expr.a);
        if(indexBase&&expr.b.k==='num')result.push({value:expr.b.v+indexBase,expr:expr.b});
        else visit(expr.b);
        return;
      case 'bin':result.push({value:expr.op,expr,operator:true});break;
      case 'num':result.push({value:expr.v,expr});break;
      case 'str':result.push({value:JSON.stringify(expr.v),expr});break;
      case 'var':result.push({value:expr.n,expr});break;
      case 'call':result.push({value:expr.name,expr});break;
    }
    subExprs(expr).forEach(visit);
  }
  exprsOf(s).forEach(visit);
  return result;
}

// Restrict normalization to ordinary string escapes understood by the
// neutral reader. Raw, interpolated and language-specific escapes stay opaque.
function stringKey(raw:string){
  if(!/^(?:'(?:[^'\\\r\n]|\\[\\'"nrt])*'|"(?:[^"\\\r\n]|\\[\\'"nrt])*")$/.test(raw))return raw;
  const value=raw.slice(1,-1).replace(/\\(.)/g,(_,c:string)=>c==='n'?'\n':c==='t'?'\t':c==='r'?'\r':c);
  return JSON.stringify(value);
}

function terminals(text:string,nodes:ConcreteNode[],language?:string){
  const result:{index:number;key:string}[]=[];
  let opaqueEnd=-1;
  nodes.forEach((node,index)=>{
    if(node.start<opaqueEnd||node.start===node.end)return;
    // A negative literal is one neutral numeric operand. Match only exact
    // signed decimals, never a subtraction or a unary expression with comments.
    if(/^(?:unary_operator|unary_expression|PrefixUnaryExpression|negative_literal)$/.test(node.kind)&&
       node.end-node.start<=64){
      const literal=text.slice(node.start,node.end);
      if(/^-\d+(?:\.\d+)?$/.test(literal)){
        opaqueEnd=node.end;
        result.push({index,key:String(Number(literal))});
        return;
      }
    }
    const quoted=/^(?:string|string_literal|raw_string_literal|char_literal|template_string|StringLiteral|NoSubstitutionTemplateLiteral)$/.test(node.kind);
    if(quoted||node.kind.includes('comment')){
      opaqueEnd=node.end;
      if(!quoted)return;
    }else if(nodes[index+1]?.parent===index)return;
    const raw=text.slice(node.start,node.end);
    if(!quoted&&/^(?:true|false|True|False)$/.test(raw)&&
       (language==='python'||language==='javascript'||language==='typescript')){
      // A capitalized identifier in JavaScript is not a boolean literal.
      const literal=language==='python'?/^(True|False)$/.test(raw):/^(true|false)$/.test(raw);
      if(literal){result.push({index,key:raw.toLowerCase()==='true'?'1':'0'});return;}
    }
    if(quoted&&(language==='python'||language==='javascript'||language==='typescript')){
      result.push({index,key:stringKey(raw)});
      return;
    }
    if(quoted||/^[a-zA-Z_]\w*$/.test(raw)||/^\d+(?:\.\d+)?$/.test(raw))
      result.push({index,key:/^\d/.test(raw)?String(Number(raw)):raw});
  });
  return result;
}

export function expressionIndex(text:string,nodes:ConcreteNode[],owners:Map<string,Occurrence>,pack:LanguageConfigJSON){
  const {ops,id:language,indexBase=0}=pack;
  const heads=valueHeads(pack);
  const lengths=new Set(['len({a})','{a}.length',pack.len,pack.typing?.lenStr]
    .filter((v):v is string=>!!v).map(v=>v.replace(/\s/g,'')));
  const incomplete=new Map<string,number>();
  // Direct grammar children only. A token in a comment or nested operand
  // cannot serve as the operator for the surrounding expression.
  const operators=new Map<number,ConcreteNode[]>();
  const spellings=new Set([...binary].map(op=>operatorToken(op,ops)));
  nodes.forEach((node,i)=>{
    if(node.parent<0||nodes[i+1]?.parent===i||!spellings.has(node.kind))return;
    if(!operators.has(node.parent))operators.set(node.parent,[]);
    operators.get(node.parent)!.push(node);
  });
  const tokens=terminals(text,nodes,language);
  const implicit=new Set<Expr>();
  const byExpression=new Map<Expr,ExpressionSite>();
  const byId=new Map<string,ExpressionSite>();
  const sites:ExpressionSite[]=[];
  for(const owner of owners.values()){
    const {statement,span,id}=owner;
    if(!span)continue;
    let limit=span.end;
    for(const body of subBlocks(statement)){
      const first=body[0]&&owners.get(body[0].id)?.span;
      if(first)limit=Math.min(limit,first.start);
    }
    let lo=0,hi=tokens.length;
    while(lo<hi){
      const mid=(lo+hi)>>>1;
      if(nodes[tokens[mid].index].start<span.start)lo=mid+1;
      else hi=mid;
    }
    const candidates=new Map<string,number[]>();
    for(let i=lo;i<tokens.length;i++){
      const {index,key}=tokens[i];
      if(nodes[index].end>limit)break;
      if(!candidates.has(key))candidates.set(key,[]);
      candidates.get(key)!.push(index);
    }
    const entries=atoms(statement,indexBase,heads).filter(atom=>{
      if(atom.operator)return false;
      if(!atom.expr||!implicitOrigin(atom.expr))return true;
      implicit.add(atom.expr);
      return false;
    });
    const totals=new Map<string,number>();
    for(const {value} of entries)totals.set(String(value),(totals.get(String(value))??0)+1);
    const positions=new Map<Expr,number>();
    // Refuse ambiguous occurrences, including implicit identifiers in lowered syntax.
    for(let i=entries.length-1;i>=0;i--){
      const {value,expr}=entries[i],key=String(value);
      const list=candidates.get(key);
      if(!list||list.length!==totals.get(key))continue;
      const index=list.pop()!;
      totals.set(key,list.length);
      if(expr)positions.set(expr,index);
    }
    function visit(expression:Expr,path:string):number|undefined{
      const token=positions.get(expression);
      const negated=expression.k==='bin'&&implicitOrigin(expression.a)==='negation';
      const children=subExprs(expression).flatMap((child,i)=>
        implicit.has(child)?[]:[visit(child,path+'.'+i)]);
      if(children.some(n=>n===undefined))return;
      const head=expression.k==='custom'?heads.get(expression.block):undefined;
      if(expression.k==='custom'&&(!head||token===undefined))return;
      if(expression.k==='call'&&token===undefined)return;
      const first=token??children[0];
      if(first===undefined)return;
      let index:number=first;
      for(const child of children){
        if(child===undefined)return;
        const target=nodes[child];
        while(nodes[index].start>target.start||nodes[index].end<target.end){
          index=nodes[index].parent;
          if(index<0)return;
        }
      }
      if(negated){
        // Include the unary sign and any parentheses, never a surrounding
        // subtraction. The lowered binary operator has no editable token.
        const operand=nodes[index];
        index=operand.parent;
        while(index>=0){
          const candidate=nodes[index];
          if(candidate.start<span!.start||candidate.end>limit)return;
          if(/^(unary_operator|unary_expression|PrefixUnaryExpression)$/.test(candidate.kind)&&
             text[candidate.start]==='-')break;
          if(!/^(parenthesized_expression|ParenthesizedExpression)$/.test(candidate.kind))return;
          index=candidate.parent;
        }
        if(index<0)return;
      }
      if(expression.k==='not'||expression.k==='len'||expression.k==='call'||head?.call){
        // A wrapper must enclose its child. For len(fn()) and not not x
        // the child already has the same grammar kind as the parent.
        if(expression.k==='not'||expression.k==='len')index=nodes[index].parent;
        const call=/^(call|call_expression|function_call|method_invocation|invocation_expression|CallExpression)$/;
        const unary=/^(not_operator|unary_expression|unary_operator|PrefixUnaryExpression)$/;
        while(index>=0){
          const candidate=nodes[index];
          if(candidate.start<span!.start||candidate.end>limit)return;
          if(expression.k==='not'&&unary.test(candidate.kind))break;
          if((expression.k==='call'||head?.call)&&call.test(candidate.kind)){
            if(head&&token!==undefined&&text.slice(candidate.start,nodes[token].end).replace(/\s/g,'')!==head.name)return;
            break;
          }
          if(expression.k==='len'){
            const operand=nodes[children[0]!];
            if(candidate.end-candidate.start-(operand.end-operand.start)>256)return;
            const wrapper=text.slice(candidate.start,operand.start)+'{a}'+text.slice(operand.end,candidate.end);
            if(lengths.has(wrapper.replace(/\s/g,'')))break;
          }
          index=candidate.parent;
        }
        if(index<0)return;
      }
      const node=nodes[index];
      if(node.start<span!.start||node.end>limit)return;
      let matched=token===undefined?undefined:nodes[token];
      if(expression.k==='bin'){
        const [left,right]=children;
        if(left!==undefined&&right!==undefined){
          const spelling=operatorToken(expression.op,ops);
          const matches=operators.get(index)?.filter(n=>n.start>=nodes[left].end&&n.end<=nodes[right].start&&
            n.kind===spelling&&text.slice(n.start,n.end)===spelling);
          if(matches?.length===1)matched=matches[0];
        }
      }
      const site={id:id+'/expr/'+path,owner:id,expression,span:node,token:matched};
      byExpression.set(expression,site);
      byId.set(site.id,site);
      sites.push(site);
      return index;
    }
    let missing=0;
    exprsOf(statement).forEach((expr,i)=>{
      if(!implicit.has(expr)&&visit(expr,String(i))===undefined)missing++;
    });
    if(missing)incomplete.set(id,missing);
  }
  return {byExpression,byId,implicit,incomplete,atByte:spanLookup(sites,site=>site.span)};
}
