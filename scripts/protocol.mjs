import {readFile,stat} from 'node:fs/promises';
import {extname} from 'node:path';
import {once} from 'node:events';

function parse(tools,path,text,id,session) {
  if(Buffer.byteLength(text)>500000) throw Error('Source exceeds 500 KB');
  const ext=extname(path).slice(1).toLowerCase();
  const lang=tools.BUILTIN.find(l=>l.id===id)??tools.BUILTIN.find(l=>[l.fileExtension,...l.extensions??[]].includes(ext));
  if(!lang) throw Error('Unknown source language');
  const ranges=new Map();
  const result=tools.parseCode(text,lang,ranges,session);
  return {...result,text,lang,ranges};
}

function languageServer(tools,send) {
  const docs=new Map(),byName=new Map();
  function forget(uri){
    for(const site of docs.get(uri)?.sites??[]){
      const bucket=byName.get(site.name);
      bucket?.delete(site);
      if(!bucket?.size)byName.delete(site.name);
    }
    docs.delete(uri);
  }
  function handle({method,id,params:p}){
    const respond=result=>send({jsonrpc:'2.0',id,result});
    const uri=p?.textDocument?.uri;
    const diagnostics=items=>send({jsonrpc:'2.0',method:'textDocument/publishDiagnostics',params:{uri,diagnostics:items}});
    const doc=docs.get(uri);
    const range=(line=1,column=1,length=1)=>{
      const start={line:Math.max(0,line-1),character:Math.max(0,column-1)};
      return {start,end:{...start,character:start.character+length}};
    };
    try {
      switch(method) {
        case 'initialize':return respond({capabilities:{textDocumentSync:1,workspaceSymbolProvider:true,hoverProvider:true,documentSymbolProvider:true,completionProvider:{},referencesProvider:true,definitionProvider:true}});
        case 'shutdown':return respond(null);
        case 'textDocument/didClose':doc?.session.dispose();forget(uri);return diagnostics([]);
        case 'textDocument/didChange':
        case 'textDocument/didOpen':{
          forget(uri);
          const session=doc?.session??new tools.SyntaxSession();
          docs.set(uri,{session,lang:doc?.lang,sites:[],lines:[]});
          const next=parse(tools,new URL(uri).pathname,p.contentChanges?.at(-1)?.text??p.textDocument.text,p.textDocument.languageId??doc?.lang?.id,session);
          next.session=session;
          next.lines=next.text.split('\n');
          const checks=tools.analyzeBlocks(next.prog??[]);
          const types=new Map(checks.bindings.map(b=>[b.block,b.type]));
          next.sites=tools.occurrences(next.prog??[]).flatMap(s=>{
            const pos=next.ranges.get(s.block);
            if(!pos)return [];
            const at=next.lines[pos.line-1]?.indexOf(s.symbol,Math.max(0,pos.column-1))??-1;
            if(at<0)return [];
            return [{name:s.symbol,inferred:s.role==='write'?types.get(s.block):undefined,kind:s.role==='function'?12:13,decl:['write','function','parameter','type'].includes(s.role),
              location:{uri,range:range(pos.line,at+1,s.symbol.length)}}];
          });
          for(const site of next.sites){
            if(!byName.has(site.name))byName.set(site.name,new Set());
            byName.get(site.name).add(site);
          }
          docs.set(uri,next);
          return diagnostics(next.error?[{severity:1,message:next.error.msg,range:range(next.error.line)}]:checks.issues.slice(0,100).map(issue=>{
            const pos=next.ranges.get(issue.block);
            return {severity:2,message:issue.message,source:'Graft',range:range(pos?.line,pos?.column)};
          }));
        }
        case 'textDocument/documentSymbol':return respond(doc?.sites.filter(s=>s.decl)??[]);
        case 'textDocument/completion':{
          if(!doc?.text)return respond([]);
          const caret=doc.lines.slice(0,p.position.line).reduce((n,l)=>n+l.length+1,0)+p.position.character;
          return respond(tools.suggest(doc.text,caret,doc.lang,true).items.map(({label,detail,insert})=>({label,detail,insertText:insert})));
        }
        case 'workspace/symbol':{
          const query=p.query.toLowerCase(),items=[];
          for(const [name,bucket] of byName)if(name.toLowerCase().includes(query)){
            for(const site of bucket)if(site.decl){
              items.push(site);
              if(items.length===200)return respond(items);
            }
          }
          return respond(items);
        }
        case 'textDocument/hover':
        case 'textDocument/definition':
        case 'textDocument/references':{
          const {line,character}=p.position;
          const name=[...(doc?.lines[line]??'').matchAll(/[\w$]+/g)].find(m=>m.index<=character&&character<m.index+m[0].length)?.[0];
          const sites=Array.from(byName.get(name)??[]);
          if(method.endsWith('hover')){
            const match=sites.find(s=>s.location.uri===uri&&s.location.range.start.line===line&&
              s.location.range.start.character<=character&&character<s.location.range.end.character);
            if(!match)return respond(null);
            return respond({contents:{kind:'plaintext',value:name+' · '+(match.inferred??(match.kind===12?'function':'symbol'))},
              range:match.location.range});
          }
          return respond(sites.filter(s=>method.endsWith('definition')?s.decl:p.context?.includeDeclaration||!s.decl).map(s=>s.location));
        }
        default:if(id!==undefined)send({jsonrpc:'2.0',id,error:{code:-32601,message:'Unsupported method'}});
      }
    } catch(e) {
      if(id!==undefined)send({jsonrpc:'2.0',id,error:{code:-32602,message:e.message}});
      else if(uri){docs.get(uri)?.session.dispose();diagnostics([{severity:1,message:e.message,range:range()}]);}
    }
  }
  handle.dispose=()=>{for(const doc of docs.values())doc.session.dispose();docs.clear();byName.clear()};
  return handle;
}

function debuggerSession(tools,send) {
  let seq=0,steps=[],at=0,source,ranges,points=new Set(),entry;
  const event=(event,body={})=>send({seq:++seq,type:'event',event,body});
  const line=i=>ranges?.get(steps[i]?.blockId)?.line;
  const stop=reason=>event('stopped',{reason,threadId:1,allThreadsStopped:true});
  return async ({seq:request_seq,command,arguments:a={}})=>{
    const reply=(body={},message)=>send({seq:++seq,type:'response',request_seq,command,success:!message,message,body});
    try {
      switch(command) {
        case 'initialize':return reply({supportsStepBack:true,supportsConfigurationDoneRequest:true});
        case 'disconnect':return reply();
        case 'launch':{
          if(!a.sourceText && (!(await stat(a.program)).isFile()||(await stat(a.program)).size>500000))throw Error('Expected a source file under 500 KB');
          const d=parse(tools,a.program,a.sourceText??await readFile(a.program,'utf8'));
          if(!d.prog)throw Error(d.error.msg);
          ranges=d.ranges;
          source={path:a.program};
          steps=tools.runProgram(d.prog,400,tools.simLookup,a.inputs??[]);
          if(!steps.length)throw Error('Empty trace');
          at=0;entry=a.stopOnEntry??true;points.clear();
          reply();return event('initialized');
        }
        case 'threads':return reply({threads:[{id:1,name:'Graft simulator'}]});
      }
      if(!steps.length)throw Error('Launch a program first');
      const step=steps[at];
      switch(command) {
        case 'setBreakpoints':
          points=new Set((a.breakpoints??[]).map(b=>b.line));
          return reply({breakpoints:[...points].map(n=>({line:n,verified:steps.some((_,i)=>line(i)===n)}))});
        case 'stackTrace':return reply({stackFrames:[{id:1,name:step.label||'Program',source,line:line(at)??1,column:1}]});
        case 'scopes':return reply({scopes:[{name:'Memory',variablesReference:1,expensive:false}]});
        case 'variables':return reply({variables:step.memory.variables.map(({name,value,type})=>({name,value:String(value),type,variablesReference:0}))});
        case 'configurationDone':
        case 'reverseContinue':
        case 'continue':
        case 'stepBack':
        case 'stepIn':
        case 'stepOut':
        case 'next':{
          reply();
          if(command==='configurationDone'&&(entry||points.has(line(at))))return stop(entry?'entry':'breakpoint');
          const reverse=['reverseContinue','stepBack'].includes(command);
          const run=['configurationDone','continue','reverseContinue'].includes(command);
          let i=command==='next'||command==='stepOut'?tools.traceTarget(steps,at,command==='next'?'over':'out'):at+(reverse?-1:1);
          if(run)while(i>=0&&i<steps.length&&!points.has(line(i)))i+=reverse?-1:1;
          if(reverse&&i<0){at=0;return stop('entry')}
          if(i<0||i>=steps.length){steps=[];return event('terminated')}
          at=i;return stop(run?'breakpoint':'step');
        }
        default:return reply({},'Unsupported command');
      }
    } catch(e){reply({},e.message)}
  };
}

export async function serve(kind,tools) {
  let buffer=Buffer.alloc(0),drain=false;
  function send(value) {
    const json=JSON.stringify(value);
    if(!process.stdout.write('Content-Length: '+Buffer.byteLength(json)+'\r\n\r\n'+json))drain=true;
  }
  const handle=(kind==='lsp'?languageServer:debuggerSession)(tools,send);
  try {
  for await(const chunk of process.stdin) {
    buffer=Buffer.concat([buffer,chunk]);
    while(buffer.length) {
      const n=buffer.indexOf('\r\n\r\n');
      if(n<0&&buffer.length<=8192)break;
      if(n<0||n>8192)throw Error('Invalid header');
      const size=Number(/^Content-Length: *(\d+)\r?$/im.exec(buffer.toString('ascii',0,n))?.[1]);
      if(!Number.isSafeInteger(size)||size>4000000)throw Error('Invalid frame size');
      if(buffer.length<n+4+size)break;
      const request=JSON.parse(buffer.toString('utf8',n+4,n+4+size));
      buffer=buffer.subarray(n+4+size);
      await handle(request);
      if(drain&&process.stdout.writableNeedDrain)await once(process.stdout,'drain');
      drain=false;
      if(kind==='dap'?request.command==='disconnect':request.method==='exit')return;
    }
  }
  if(buffer.length)throw Error('Incomplete frame');
  } finally {handle.dispose?.();}
}
