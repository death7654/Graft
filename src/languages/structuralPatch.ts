import type {CodeLine,Expr,LanguageConfigJSON,Stmt} from '../types';
import {exprsOf,subBlocks,subExprs,walkStmts} from '../types/ast';
import {canonical} from '../types/equivalence';
import {parseCode,type SourceRange} from './dynamic';
import {sourceIR} from './sourceIR';

export type Change=SourceRange&{original:string;replacement:string;fromLine?:number;movedFrom?:number[];movedTo?:number|'end'};
type Document=ReturnType<typeof sourceIR>;

// Align each lexical body independently. Only unique headers can anchor an
// insertion or deletion. Children are compared within their own scope.
function header(s:Stmt){
  if(s.kind==='custom')return canonical({...s,bodies:Object.keys(s.bodies).sort()});
  if('body' in s)return canonical({...s,body:undefined,orelse:undefined});
  return canonical(s);
}
function sameShape(a:Expr,b:Expr):boolean{
  if(a.k!==b.k)return false;
  if(a.k==='custom'&&b.k==='custom'&&a.block!==b.block)return false;
  const left=subExprs(a),right=subExprs(b);
  return left.length===right.length&&left.every((child,index)=>sameShape(child,right[index]));
}

function positions(keys:string[]){
  const index=new Map<string,number>();
  keys.forEach((key,i)=>index.set(key,index.has(key)?-1:i));
  return index;
}
// A positional token patch can pass semantic reparse after a swap while
// leaving the old comments behind. Detect out-of-order common headers first.
function inverted(left:string[],right:string[]){
  const positions=new Map<string,number[]>();
  for(let i=right.length-1;i>=0;i--){
    const key=right[i];
    if(!positions.has(key))positions.set(key,[]);
    positions.get(key)!.push(i);
  }
  let previous=-1;
  for(const key of left){
    const next=positions.get(key)?.pop();
    if(next===undefined)continue;
    if(next<previous)return true;
    previous=next;
  }
  return false;
}

// Repeated container headers alone cannot distinguish two sibling loops
// with the same condition. Only expand those keys when checking for moves.
function movementKeys(before:Stmt[],after:Stmt[],left:string[],right:string[]){
  const repeated=new Set<string>();
  for(const keys of [left,right]){
    const seen=new Set<string>();
    for(const key of keys){
      if(seen.has(key))repeated.add(key);
      seen.add(key);
    }
  }
  const expand=(items:Stmt[],keys:string[])=>keys.map((key,i)=>
    repeated.has(key)&&subBlocks(items[i]).length?canonical(items[i]):key);
  return repeated.size?{left:expand(before,left),right:expand(after,right)}:{left,right};
}

export function hasStatementMove(before:Stmt[],after:Stmt[]):boolean{
  if(before.length!==after.length)return true;
  if(before.length>1){
    const keys=movementKeys(before,after,before.map(header),after.map(header));
    if(inverted(keys.left,keys.right))return true;
  }
  for(let i=0;i<before.length;i++){
    const a=subBlocks(before[i]),b=subBlocks(after[i]);
    if(a.length!==b.length)return true;
    for(let j=0;j<a.length;j++)if(hasStatementMove(a[j],b[j]))return true;
  }
  return false;
}

const containers=new Set(['if','while','for','repeat','function']);
// Only single-line assignments with an explicit simulator contract can
// participate in these splices. Never splice opaque native source blocks.
const editableStatements=new Set(['r.right_assign','r.outer_assign','r.outer_right',
  'rust.vector_clone','rust.vector_take','cpp.member_write','cpp.increment','cpp.decrement']);
function editableLeaf(s:Stmt){
  return leaves.has(s.kind)||(s.kind==='custom'&&editableStatements.has(s.block)&&!Object.keys(s.bodies).length);
}
const leaves=new Set(['print','invoke','set','change','push','return','break','continue']);

export function structuralPatch(source:string,doc:Document,edited:Stmt[],lang:LanguageConfigJSON,
  lines:readonly CodeLine[],path:string,headerChanges:(before:Stmt,after:Stmt)=>Change[],
  report?:(reason:string,line?:number)=>void){
  const original=doc.parsed.prog;
  if(!original||doc.parsed.error)return;
  if(!doc.cst.length){report?.('Structural review needs the source grammar. Check the language pack and retry.');return;}
  function decline(stmt:Stmt,reason:string){
    report?.(reason,doc.ranges.get(stmt.id)?.line);
    return false;
  }
  const generated=new Map<string,string|null>();
  const lineNumbers=new Map<string,number>();
  let rowIndex=0;
  for(const row of lines){
    rowIndex++;
    if(!row.blockId||row.scaffold)continue;
    lineNumbers.set(row.blockId,rowIndex);
    generated.set(row.blockId,generated.has(row.blockId)?null:row.text.trimStart());
  }
  const changes:Change[]=[];
  const comments:{start:number;end:number}[]=[];
  function touchesComment(start:number,end:number){
    let lo=0,hi=comments.length;
    while(lo<hi){
      const mid=(lo+hi)>>>1;
      if(comments[mid].start<end)lo=mid+1;
      else hi=mid;
    }
    return lo>0&&comments[lo-1].end>start;
  }
  const trailingComments=new Map<number,number>();
  const starts=[0];
  for(let i=0;i<source.length;i++)if(source[i]==='\n')starts.push(i+1);
  let line=0;
  for(const node of doc.cst){
    if(!node.kind.includes('comment'))continue;
    const previous=comments[comments.length-1];
    if(previous&&previous.end>=node.start)previous.end=Math.max(previous.end,node.end);
    else comments.push({start:node.start,end:node.end});
    while(line+1<starts.length&&starts[line+1]<=node.start)line++;
    if(!trailingComments.has(line)&&node.end<=(starts[line+1]??source.length)&&
       !source.slice(node.end,starts[line+1]??source.length).trim())
      trailingComments.set(line,node.start);
  }
  function physical(s:Stmt,asBoundary=false){
    const range=doc.ranges.get(s.id);
    const array=asBoundary&&s.kind==='custom'&&s.block===lang.id+'.nested_array';
    if(!range||(!array&&!editableLeaf(s)&&!containers.has(s.kind)))return;
    const i=range.line-1;
    let last=i;
    while(last+1<starts.length&&starts[last+1]<range.end)last++;
    // Line-based adapters can expose only the header. Never treat that
    // header as the entire control-flow block.
    if(containers.has(s.kind)&&last===i)return;
    if((array||editableLeaf(s))&&last!==i)return;
    const start=starts[i],end=starts[last+1]??source.length;
    if(start===undefined||range.start<start||range.end>end)return;
    const indent=source.slice(start,range.start);
    const raw=source.slice(start,end);
    const newline=raw.endsWith('\r\n')?'\r\n':raw.endsWith('\n')?'\n':'';
    const trailing=trailingComments.get(last);
    const contentEnd=trailing!==undefined&&trailing>=range.end?trailing:end;
    // A Python comment ending in CRLF can include the CR in its CST span.
    // Keep the complete separator owned by the physical row.
    const syntaxLimit=end-newline.length+Number(newline==='\r\n'&&trailing!==undefined);
    if(!/^[ \t]*$/.test(indent)||range.end>syntaxLimit||
      source.slice(range.end,contentEnd).trim())return;
    return {start,end,indent,newline,line:range.line,last:last+1,raw};
  }
  // A changed expression can still fit inside the original statement.
  // Parse the generated module lazily and match its block ID to a single
  // statement before borrowing any text from it.
  let rendered:{text:string;doc:Document;rows:Map<number,Stmt|null>}|undefined;
  function generatedModule(){
    if(!rendered){
      const text=lines.map(row=>row.text).join('\n');
      const generatedDoc=sourceIR(text,lang,{path});
      if(generatedDoc.parsed.error||!generatedDoc.parsed.prog)return;
      const rows=new Map<number,Stmt|null>();
      for(const {statement} of generatedDoc.byId.values()){
        const row=generatedDoc.ranges.get(statement.id)?.line;
        if(row!==undefined)rows.set(row,rows.has(row)?null:statement);
      }
      rendered={text,doc:generatedDoc,rows};
    }
    return rendered;
  }
  function containerLines(stmt:Stmt,indent:string){
    const module=generatedModule();
    const expected=module?.rows.get(lineNumbers.get(stmt.id)!);
    if(!module||!expected||canonical(expected)!==canonical(stmt))return;
    let safe=true;
    walkStmts([expected],child=>{
      const site=module.doc.byStatement.get(child.id);
      if(!site?.span||module.doc.unsupported.has(site.id)||(child.kind==='custom'&&!editableLeaf(child)))safe=false;
    });
    if(!safe)return;
    const range=module.doc.ranges.get(expected.id);
    if(!range)return;
    const raw=module.text.slice(range.start,range.end);
    if(!raw.includes('\n')||raw.includes('\r'))return;
    const prefix=module.text.slice(range.start-range.column+1,range.start);
    if(!/^[ \t]*$/.test(prefix))return;
    const rows=raw.split('\n');
    for(let i=1;i<rows.length;i++){
      if(rows[i]&&!rows[i].startsWith(prefix))return;
      rows[i]=rows[i].slice(prefix.length);
    }
    return rows.map(row=>row?indent+row:'');
  }
  function replaceExpression(before:Stmt,after:Stmt){
    if(!generated.get(after.id)||!['print','set','return','if','while','invoke'].includes(before.kind))return false;
    if("name" in before&&(!("name" in after)||before.name!==after.name))return false;
    const occurrence=doc.byStatement.get(before.id);
    const range=doc.ranges.get(before.id);
    if(!range||!occurrence||doc.unsupported.has(occurrence.id))return false;
    const module=generatedModule();
    if(!module)return false;
    const expected=module.rows.get(lineNumbers.get(after.id)!);
    if(!expected||header(expected)!==header(after))return false;
    const originalRoots=exprsOf(before),nextRoots=exprsOf(expected);
    if(originalRoots.length!==nextRoots.length)return false;
    const staged:Change[]=[];
    const output=module;
    const bounds=range;
    function plan(old:Expr,next:Expr,parent?:Expr):boolean{
      // Descend only through matching operators and argument positions.
      // Do not map across index-base rewrites or pack-specific templates.
      const parallel=old.k==='bin'&&next.k==='bin'&&old.op===next.op||
        old.k==='call'&&next.k==='call'&&old.name===next.name&&old.args.length===next.args.length||
        old.k==='not'&&next.k==='not'||old.k==='len'&&next.k==='len';
      if(parallel){
        const children=subExprs(next);
        return subExprs(old).every((child,i)=>plan(child,children[i],old));
      }
      if(canonical(old)===canonical(next))return true;
      if(doc.expressions.implicit.has(old)||output.doc.expressions.implicit.has(next))return false;
      const site=doc.expressions.byExpression.get(old);
      const target=output.doc.expressions.byExpression.get(next);
      if(!site||!target)return false;
      const {start,end}=site.span;
      if(start<bounds.start||end>bounds.end||end<=start||touchesComment(start,end))return false;
      const raw=source.slice(start,end);
      if(/[\r\n]/.test(raw)||lang.id==='typescript'&&/\/\/|\/\*/.test(raw))return false;
      let replacement=output.text.slice(target.span.start,target.span.end);
      if(!replacement||/[\r\n]/.test(replacement)||replacement===raw)return false;
      // Parentheses can be outside the grammar span of a binary operand.
      if((parent?.k==='bin'||parent?.k==='not')&&(next.k==='bin'||next.k==='not'))
        replacement='('+replacement+')';
      let lo=bounds.line-1,hi=starts.length;
      while(lo+1<hi){
        const mid=(lo+hi)>>>1;
        if(starts[mid]<=start)lo=mid;else hi=mid;
      }
      staged.push({line:lo+1,column:start-starts[lo]+1,start,end,original:raw,replacement});
      return true;
    }
    if(!originalRoots.every((expr,i)=>plan(expr,nextRoots[i]))||!staged.length)return false;
    for(const change of staged)changes.push(change);
    return true;
  }
  // Record transferable statements before rendering them. A destination can be visited
  // before its source, and deleting a commented line is only safe when we
  // know that the same line will be inserted elsewhere.
  const pending:Array<()=>boolean>=[];
  const removed:Stmt[]=[],added:Stmt[]=[];
  let deletionGaps=0;
  const destinations=new Map<Stmt,Stmt>();
  const origins=new Map<Stmt,Stmt>();
  const pairedFunctions=new Map<Stmt,Stmt>();

  function transferable(s:Stmt){
    return editableLeaf(s)||(s.kind!=='function'&&containers.has(s.kind));
  }
  function indexTransfers(roots:Stmt[]){
    const owner=new Map<Stmt,Stmt|undefined>();
    const unique=new Map<string,Stmt|null>();
    function visit(body:Stmt[],fn?:Stmt){
      for(const stmt of body){
        if(transferable(stmt)){
          const key=header(stmt);
          unique.set(key,unique.has(key)?null:stmt);
          owner.set(stmt,fn);
        }
        for(const child of subBlocks(stmt))visit(child,
          stmt.kind==='function'||stmt.kind==='custom'?stmt:fn);
      }
    }
    visit(roots);
    return {owner,unique};
  }

  function matchMoves(before:Stmt[],after:Stmt[]){
    if(!removed.length||!added.length)return true;
    const left=indexTransfers(before),right=indexTransfers(after);
    const wanted=new Set(added.map(header));
    const targets=new Set(added);
    for(const stmt of removed){
      const key=header(stmt);
      if(!wanted.has(key))continue;
      const target=right.unique.get(key);
      if(left.unique.get(key)!==stmt||!target||!targets.has(target))return false;
      const src=left.owner.get(stmt),dst=right.owner.get(target);
      const sameThread=src?!!dst&&pairedFunctions.get(src)===dst:!dst;
      if(!sameThread)return false;
      if(stmt.kind==='break'||stmt.kind==='continue'||stmt.sourceScope)return false;
      const row=physical(stmt);
      if(!row||hasLeadingDirective(row.line))return false;
      if(containers.has(stmt.kind)){
        if(canonical(stmt)!==canonical(target))return false;
        // Keep function declarations, native regions and context-sensitive
        // jumps out of transfers, even when nested several levels down.
        let safe=true;
        walkStmts([stmt],child=>{
          if(!transferable(child)||child.sourceScope||child.kind==='break'||child.kind==='continue')safe=false;
        });
        if(!safe)return false;
        const following=source.slice(row.end,starts[row.last+1]??source.length);
        if(/^[ \t]*(?:#|\/\/|\/\*)/.test(following)&&following.search(/\S/)>row.indent.length)return false;
      }
      origins.set(target,stmt);
      destinations.set(stmt,target);
    }
    return true;
  }

  function hasLeadingDirective(line:number){
    if(line<=1)return false;
    const start=starts[line-2],end=starts[line-1];
    const previous=source.slice(start,end).trimStart();
    return /^(?:#|\/\/|\/\*|\*|--|@)/.test(previous)||
      trailingComments.get(line-2)===end-previous.length;
  }

  function pair(before:Stmt,after:Stmt){
    if(before.kind!==after.kind)return false;
    if(before.kind==='function')pairedFunctions.set(before,after);
    if(header(before)!==header(after)){
      const oldValues=exprsOf(before),newValues=exprsOf(after);
      if(oldValues.length!==newValues.length)return false;
      if(oldValues.some((expr,i)=>!sameShape(expr,newValues[i]))){
        if(!replaceExpression(before,after))return false;
      }else{
        try{
          const planned=headerChanges(before,after);
          if(!planned.length)return false;
          for(const change of planned)changes.push(change);
        }catch{return false;}
      }
    }
    const left=subBlocks(before),right=subBlocks(after);
    if(left.length!==right.length)return false;
    for(let i=0;i<left.length;i++)if(!align(left[i],right[i]))return false;
    return true;
  }
  function gap(before:Stmt[],after:Stmt[],lo:number,hi:number,from:number,to:number):boolean{
    if(lo===hi&&from===to)return true;
    if(lo!==hi&&from!==to){
      if(hi-lo===to-from){
        for(let i=lo;i<hi;i++)if(!pair(before[i],after[from+i-lo]))return false;
        return true;
      }
      // Multiple edited siblings can share a gap with insertions or deletions.
      // Match unique kinds first, then named targets for repeated kinds.
      // Require complete ordered coverage of the shorter side so ambiguous
      // matches never turn into a speculative delete and reinsert.
      const left=before.slice(lo,hi),right=after.slice(from,to);
      const kinds=(s:Stmt)=>s.kind==='custom'?'custom:'+s.block:s.kind;
      const a=positions(left.map(kinds)),b=positions(right.map(kinds));
      function key(s:Stmt){
        const kind=kinds(s);
        if(a.get(kind)!==-1&&b.get(kind)!==-1)return kind;
        const name=s.kind==='custom'?s.fields.name:'name' in s?s.name:undefined;
        return JSON.stringify([kind,name]);
      }
      const old=positions(left.map(key)),next=positions(right.map(key));
      let x=lo,y=from,matched=0;
      for(const [k,i] of old){
        const j=next.get(k);
        if(j===undefined)continue;
        if(i<0||j<0||from+j<y)return decline(before[lo],'Edited statements repeat or changed order. Review the insertion separately.');
        const u=lo+i,v=from+j;
        if(u>x&&v>y)return false;
        if(!gap(before,after,x,u,y,v)||!pair(before[u],after[v]))return false;
        x=u+1;y=v+1;matched++;
      }
      return matched===Math.min(left.length,right.length)&&gap(before,after,x,hi,y,to);
    }
    if(lo<hi)deletionGaps++;
    for(let i=lo;i<hi;i++)if(transferable(before[i]))removed.push(before[i]);
    for(let i=from;i<to;i++)if(transferable(after[i]))added.push(after[i]);
    pending.push(()=>renderGap(before,after,lo,hi,from,to));
    return true;
  }
  const removalChanges=new Map<Stmt,Change>();
  const targetLines=new Map<Stmt,number|'end'>();
  function renderGap(before:Stmt[],after:Stmt[],lo:number,hi:number,from:number,to:number){
    if(lo!==hi){
      for(let i=lo;i<hi;i++){
        const row=physical(before[i]);
        if(!row)return false;
        if(!destinations.has(before[i])&&touchesComment(row.start,row.end))
          return decline(before[i],'Removing this statement would discard a comment. Move the comment in the source first.');
        if(containers.has(before[i].kind)){
          let safe=true;
          walkStmts([before[i]],child=>{
            const site=doc.byStatement.get(child.id);
            if(!site?.span||doc.unsupported.has(site.id)||(child.kind==='custom'&&!editableLeaf(child))||
               site.span.start<row.start||site.span.end>row.end)safe=false;
          });
          if(!safe)return false;
        }
        // The TypeScript compiler omits trivia in its preorder stream.
        if(lang.id==='typescript'&&/\/\/|\/\*/.test(row.raw))return false;
        const change={start:row.start,end:row.end,line:row.line,column:1,original:row.raw,replacement:''};
        removalChanges.set(before[i],change);
        changes.push(change);
      }
      return true;
    }
    // Prefer the preceding line so blank lines and documentation comments
    // stay with the following declaration.
    const previous=lo>0?physical(before[lo-1],true):undefined;
    const append=!!previous;
    const anchor=previous??(before[lo]?physical(before[lo],true):undefined);
    if(!anchor)return false;
    const eol=anchor.newline||source.match(/\r?\n/)?.[0]||'\n';
    const inserted:string[]=[];
    const movedFrom:number[]=[];
    for(let i=from;i<to;i++){
      const stmt=after[i];
      let text=generated.get(stmt.id);
      // Independently parsed fragments may reuse statement IDs. Resolve a
      // collision only if a unique generated row has the same parsed content.
      if(text===null&&editableLeaf(stmt)){
        const module=generatedModule();
        const matches=module&&lines.filter((line,index)=>{
          if(line.blockId!==stmt.id||line.scaffold)return false;
          const parsed=module.rows.get(index+1);
          return parsed&&canonical(parsed)===canonical(stmt);
        });
        if(matches?.length===1)text=matches[0].text.trimStart();
      }
      const origin=origins.get(stmt);
      if(origin){
        if(!append&&hasLeadingDirective(anchor.line))return false;
        const row=physical(origin);
        if(!row)return false;
        const content=row.raw.slice(row.indent.length,row.raw.length-row.newline.length);
        if(row.indent===anchor.indent||row.line===row.last)inserted.push(anchor.indent+content);
        else{
          // Only reindent lines with known ownership. Continuations and
          // multiline literal contents must never be rewritten as indentation.
          if(lang.id!=='python')return false;
          const owned=new Set<number>();
          walkStmts([origin],child=>{
            const range=doc.ranges.get(child.id);
            if(range)owned.add(range.line);
          });
          const rows=row.raw.slice(0,row.raw.length-row.newline.length).split(/\r?\n/);
          for(let n=0;n<rows.length;n++){
            const raw=rows[n];
            if(!raw.trim()){inserted.push(raw);continue;}
            if(!raw.startsWith(row.indent))return false;
            if(!owned.has(row.line+n)&&(!raw.trimStart().startsWith('#')||
              trailingComments.get(row.line+n-1)!==starts[row.line+n-1]+raw.search(/\S/)))return false;
            inserted.push(anchor.indent+raw.slice(row.indent.length));
          }
        }
        movedFrom.push(row.line);
        targetLines.set(stmt,!append?anchor.line:anchor.end===source.length?'end':anchor.last+1);
        continue;
      }
      if(!text||/[\r\n]/.test(text))return false;
      if(editableLeaf(stmt))inserted.push(anchor.indent+text);
      else if(containers.has(stmt.kind)){
        const rows=containerLines(stmt,anchor.indent);
        if(!rows)return false;
        for(const row of rows)inserted.push(row);
      }else return false;
    }
    const start=append?anchor.end:anchor.start;
    const unterminated=append&&!anchor.newline;
    const replacement=unterminated?eol+inserted.join(eol):inserted.join(eol)+eol;
    changes.push({start,end:start,original:'',replacement,...(movedFrom.length?{movedFrom}:{}),
      line:append?anchor.last+Number(!unterminated):anchor.line,column:unterminated?start-starts[anchor.last-1]+1:1});
    return true;
  }
  // Fold edits into a moved region before emitting its destination patch.
  // All offsets still refer to the original file, including nested moves.
  function movedText(before:Stmt,after:Stmt,row:NonNullable<ReturnType<typeof physical>>){
    if(canonical(before)===canonical(after))return row.raw;
    const offset=changes.length,queued=pending.length;
    const deleted=deletionGaps,inserted=added.length;
    if(!pair(before,after))return;
    // Only pure insertions can be resolved locally. A deletion could be
    // the source of a transfer elsewhere in the file.
    if(deletionGaps!==deleted)return;
    for(const render of pending.splice(queued))if(!render())return;
    added.length=inserted;
    const local=changes.splice(offset).sort((a,b)=>a.start-b.start||a.end-b.end);
    if(!local.length)return;
    const parts:string[]=[];
    let cursor=row.start;
    for(const edit of local){
      if(edit.start<cursor||edit.end>row.end||edit.start>edit.end||
         source.slice(edit.start,edit.end)!==edit.original)return;
      parts.push(source.slice(cursor,edit.start),edit.replacement);
      cursor=edit.end;
    }
    parts.push(source.slice(cursor,row.end));
    return parts.join('');
  }
  function reorder(before:Stmt[],after:Stmt[],left:string[],right:string[],index:Map<string,number>){
    const order=right.map(key=>index.get(key)??-1);
    if(order.includes(-1)||new Set(order).size!==order.length)return false;
    // Treat each independent permutation as a separate region. Keep the
    // intervening whitespace and the destination's final line ending.
    for(let lo=0;lo<order.length;){
      if(order[lo]===lo){
        if(!pair(before[lo],after[lo]))return false;
        lo++;
        continue;
      }
      let hi=order[lo];
      for(let i=lo;i<=hi;i++)hi=Math.max(hi,order[i]);
      const rows:NonNullable<ReturnType<typeof physical>>[]=[];
      for(let i=lo;i<=hi;i++){
        const stmt=before[i],row=physical(stmt);
        if(!row||left[order[i]]!==right[i])return false;
        let safe=true;
        walkStmts([stmt],child=>{
          const site=doc.byStatement.get(child.id);
          if(!site?.span||doc.unsupported.has(site.id)||(child.kind==='custom'&&!editableLeaf(child))||
             site.span.start<row.start||site.span.end>row.end)safe=false;
        });
        if(!safe)return false;
        const prev=rows[rows.length-1];
        if(prev&&(prev.end>row.start||prev.indent!==row.indent))return false;
        // Never cross a declaration, directive, or standalone comment whose
        // ownership cannot be established from the block representation.
        if(prev&&source.slice(prev.end,row.start).trim())return false;
        if(!prev&&hasLeadingDirective(row.line))return false;
        rows.push(row);
      }
      for(let i=lo;i<=hi;i++){
        if(order[i]===i){
          if(!pair(before[i],after[i]))return false;
          continue;
        }
        const dest=rows[i-lo],origin=rows[order[i]-lo];
        const text=movedText(before[order[i]],after[i],origin);
        if(text===undefined||!text.endsWith(origin.newline))return false;
        const replacement=text.slice(0,text.length-origin.newline.length)+dest.newline;
        changes.push({start:dest.start,end:dest.end,line:dest.line,column:1,fromLine:origin.line,
          original:dest.raw,replacement});
      }
      lo=hi+1;
    }
    return true;
  }
  function align(before:Stmt[],after:Stmt[]):boolean{
    const left=before.map(header),right=after.map(header);
    const a=positions(left),b=positions(right);
    const identical=left.length===right.length&&left.every((key,i)=>key===right[i]);
    if(before.length>1&&before.length===after.length){
      const keys=movementKeys(before,after,left,right);
      if(inverted(keys.left,keys.right))return reorder(before,after,keys.left,keys.right,positions(keys.left));
    }
    let lo=0,from=0;
    for(let i=0;i<left.length;i++){
      const key=left[i];
      const j=identical?i:b.get(key);
      if(j===undefined)continue;
      if(j<from||(!identical&&a.get(key)===-1))
        return decline(before[i],'Repeated or reordered statements prevent a unique match. Review one change at a time.');
      if(!gap(before,after,lo,i,from,j))return false;
      if(!pair(before[i],after[j]))return false;
      lo=i+1;
      from=j+1;
    }
    return gap(before,after,lo,left.length,from,right.length);
  }
  if(!align(original,edited)||!matchMoves(original,edited))return;
  for(const render of pending)if(!render())return;
  for(const [src,dst] of destinations){
    const deletion=removalChanges.get(src),line=targetLines.get(dst);
    if(!deletion||line===undefined)return;
    deletion.movedTo=line;
  }
  if(!changes.length)return;
  changes.sort((a,b)=>a.start-b.start||a.end-b.end);
  // Removing an unterminated last row exposes the separator on its left.
  // Consume that separator once, even if an insertion shares the boundary.
  if(destinations.size&&!source.endsWith('\n')){
    let boundary=source.length,first=changes.length;
    while(first>0){
      const change=changes[first-1];
      if(change.end!==boundary)break;
      if(change.replacement){
        if(change.start===boundary&&change.start===source.length)first--;
        else break;
      }else{boundary=change.start;first--;}
    }
    if(boundary>0&&boundary<source.length&&source[boundary-1]==='\n'){
      const previous=changes[first-1];
      if(previous?.end===boundary&&previous.replacement.endsWith('\n')){
        previous.replacement=previous.replacement.replace(/\r?\n$/,'');
      }else{
        const separator=source[boundary-2]==='\r'?boundary-2:boundary-1;
        const removal=changes[first];
        removal.start=separator;
        removal.original=source.slice(separator,removal.end);
      }
    }
  }
  let cursor=0;
  const parts:string[]=[];
  for(const change of changes){
    if(change.start<cursor){report?.('Source edits overlap. Review one change at a time.',change.line);return;}
    parts.push(source.slice(cursor,change.start),change.replacement);
    cursor=change.end;
  }
  const text=parts.join('')+source.slice(cursor);
  const checked=parseCode(text,lang,undefined,undefined,{path});
  if(checked.error||!checked.prog||canonical(checked.prog)!==canonical(edited)){
    report?.('The proposed source did not reproduce the edited blocks. Regenerate the code and review again.');
    return;
  }
  return {text,patches:changes};
}
