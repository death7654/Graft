import type {CustomArg,CustomBlockDef,Stmt} from '../types';

export type Row=Array<number|Row>;
type Literal={row:Row;depth:number;dimensions:number[];rectangular:boolean;slots:number};

// Only literal integers enter the simulator. Never evaluate a field as source.
export function readRows(text:string):Literal{
  if(text.length>200000)throw Error('Nested array literal is too large');
  if(/[^\s0-9,\[\]\-]/.test(text))throw Error('Expected nested rows of decimal integers');
  let slots=0,depth=0,rectangular=true;
  const dimensions:number[]=[];
  const root:unknown=JSON.parse(text);
  function visit(row:unknown,level:number):asserts row is Row{
    if(!Array.isArray(row)||level>32)throw Error('Expected an array of at most 32 dimensions');
    slots+=row.length+1;
    if(slots>20000)throw Error('Nested array exceeds the simulator memory budget');
    if(dimensions[level-1]===undefined)dimensions.push(row.length);
    else if(dimensions[level-1]!==row.length)rectangular=false;
    for(const item of row){
      if(Array.isArray(item))visit(item,level+1);
      else{
        if(!Number.isSafeInteger(item)||item< -2147483648||item>2147483647)
          throw Error('Use 32-bit integers in a nested array');
        if(depth&&depth!==level)throw Error('Array values must have the same nesting depth');
        depth=level;
      }
    }
  }
  visit(root,1);
  depth=depth||dimensions.length;
  if(depth<2||dimensions.length>depth)throw Error('Expected nested rows at a consistent depth');
  return {row:root,depth,dimensions,rectangular,slots};
}

const ids=new Set(['python','ruby','javascript','typescript','lua','rust','cpp','c','r','java','csharp']);
const script=(id:string)=>id==='javascript'||id==='typescript';
export function nestedArray(id:string):CustomBlockDef|undefined{
  if(!ids.has(id))return;
  const args:CustomArg[]=[{kind:'name',name:'name',default:'grid'},{kind:'field',name:'items',default:'[[1,2],[3,4]]'}];
  if(script(id))args.unshift({kind:'dropdown',name:'binding',options:['let','const','var']});
  return {id:'nested_array',category:'arrays',shape:'statement',portable:true,declares:true,sim:'list_nested',
    message:'nested array '+(script(id)?'{binding} ':'')+'{name} = {items}',
    tooltip:'One bracket pair per dimension. Each row owns its own storage.',args,
    code:{open:'{name} = {items}'},defines:[{arg:'name',type:'list'}]};
}
function typeName(id:string,n:number){
  const cls=id==='cpp'?'std::vector':id==='rust'?'Vec':'List';
  return (cls+'<').repeat(n)+(id==='rust'?'i64':'int')+'>'.repeat(n);
}
export function renderRows(id:string,name:string,text:string,binding='let'){
  if(!/^[A-Za-z_]\w*$/.test(name))throw Error('Expected a nested array variable name');
  const {row,depth,dimensions,rectangular}=readRows(text);
  function render(value:number|Row,level:number):string{
    if(typeof value==='number')return String(value);
    const values=value.map(v=>render(v,level-1)).join(', ');
    switch(id){
      case 'c': case 'cpp': case 'lua':return '{'+values+'}';
      case 'rust':return 'vec!['+values+']';
      case 'java':return 'new ArrayList<>(Arrays.asList('+values+'))';
      case 'csharp':return 'new '+typeName(id,level)+' { '+values+' }';
      case 'r':return (level===1?'c(':'list(')+values+')';
      default:return '['+values+']';
    }
  }
  const rhs=render(row,depth);
  switch(id){
    case 'python':case 'ruby':return name+' = '+rhs;
    case 'javascript':case 'typescript':
      if(!['let','const','var'].includes(binding))throw Error('Invalid array binding');
      return binding+' '+name+' = '+rhs+';';
    case 'lua':return 'local '+name+' = '+rhs;
    case 'r':return name+' <- '+rhs;
    case 'rust':return 'let mut '+name+': '+typeName(id,depth)+' = '+rhs+';';
    case 'cpp':return typeName(id,depth)+' '+name+' = '+rhs+';';
    case 'c':
      if(!rectangular||dimensions.includes(0))throw Error('C arrays need rectangular, nonempty rows');
      return 'int '+name+dimensions.map(n=>'['+n+']').join('')+' = '+rhs+';';
    case 'java':case 'csharp':return 'var '+name+' = '+rhs+';';
    default:throw Error('Nested array generation unavailable for '+id);
  }
}

// Match whole declarations. Reject operators, calls and partial matches before
// normalizing delimiters, then compare typed declarations against the result.
export function parseRows(id:string,line:string,statementId:string):Stmt|undefined{
  if(!ids.has(id)||!line.includes('=')&&id!=='r')return;
  const equal=line.indexOf(id==='r'?'<-':'=');
  if(equal<0)return;
  const left=line.slice(0,equal).trim();
  const raw=line.slice(equal+(id==='r'?2:1)).trim().replace(/;$/,'').trim();
  if(!/^(?:\[|\{|vec!|new\s+|list\s*\()/.test(raw))return;
  const name=(id==='rust'?/^let\s+mut\s+(\w+)/:id==='c'?/^int\s+(\w+)/:/([a-zA-Z_]\w*)$/).exec(left)?.[1];
  if(!name||!/^[A-Za-z_]\w*$/.test(name))return;
  let body=raw;
  if(id==='java')body=body.replace(/new\s+ArrayList<>\(Arrays\.asList\(/g,'[').replace(/\)\)/g,']');
  if(id==='csharp')body=body.replace(/new\s+(?:List<)+int>+\s*/g,'');
  if(id==='rust')body=body.replace(/vec!\s*\[/g,'[');
  if(id==='r')body=body.replace(/(?:list|c)\s*\(/g,'[').replace(/\)/g,']');
  if(['lua','c','cpp','csharp'].includes(id))body=body.replace(/\{/g,'[').replace(/\}/g,']');
  if(!/^\[\s*\[/.test(body)||/[^\s0-9,\[\]\-]/.test(body))return;
  try{
    const items=JSON.stringify(readRows(body).row);
    const binding=script(id)?left.split(/\s+/)[0]:undefined;
    const canonical=renderRows(id,name,items,binding);
    const compact=(s:string)=>s.replace(/\s/g,'').replace(/;$/,'');
    const inferred=id==='rust'&&/^let\s+mut\s+\w+$/.test(left)&&compact(raw)===compact(canonical.split('=')[1]);
    if(!inferred&&compact(line)!==compact(canonical))return;
    const fields:Record<string,string>={name,items};
    if(binding)fields.binding=binding;
    return {kind:'custom',id:statementId,block:id+'.nested_array',fields,inputs:{},bodies:{}};
  }catch{return;}
}
