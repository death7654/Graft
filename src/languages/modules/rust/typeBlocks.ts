import type {Block} from 'blockly';

const array='graft_rust_array',scalar='graft_rust_scalar',vec='graft_rust_vec';
const typeCheck='RustType',vecCheck='RustVec';
const scalarPattern=/^[A-Za-z_]\w*(?:::[A-Za-z_]\w*)*$/;
export const rustTypeBlocks=[
  {type:array,message0:'[ %1 ; %2 ]',args0:[{type:'input_value',name:'ELEMENT',check:typeCheck},
    {type:'field_number',name:'SIZE',value:4,min:0,max:4294967295,precision:1}],
    output:typeCheck,colour:'#496984',inputsInline:true,tooltip:'A fixed-length Rust array. Nest arrays to add dimensions.'},
  {type:scalar,message0:'type %1',args0:[{type:'field_input',name:'TYPE',text:'i32'}],
    output:typeCheck,colour:'#496984',tooltip:'A Rust type such as i32, f64, String or a project type.'},
  {type:vec,message0:'Vec < %1 >',args0:[{type:'input_value',name:'ELEMENT',check:typeCheck}],
    output:[typeCheck,vecCheck],colour:'#496984',inputsInline:true,tooltip:'An owned vector. Plug another Vec in here for a vector of vectors.'}
];
export const vectorSocket={type:'input_value',name:'vectorType',check:vecCheck};
const leaf=(name:string)=>({type:scalar,fields:{TYPE:name}});
export const rustTypeItems=[
  {kind:'block',type:array,inputs:{ELEMENT:{shadow:leaf('i32')}}},
  {kind:'block',type:vec,inputs:{ELEMENT:{shadow:leaf('i32')}}},
  {kind:'block',...leaf('i32')}
];

type TypeState={type:string;fields?:{TYPE:string}|{SIZE:number};inputs?:{ELEMENT:{block?:TypeState;shadow:TypeState}}};
export function parseVector(value:string){
  // Read each delimiter once. Whitespace may separate tokens, never identifiers.
  let offset=0;
  const take=(pattern:RegExp)=>{
    pattern.lastIndex=offset;
    const match=pattern.exec(value);
    if(match)offset=pattern.lastIndex;
    return match?.[1];
  };
  const layers:string[]=[];
  const opening=/\s*(Vec\s*<|\[)/y;
  for(let token=take(opening);token;token=take(opening)){
    if(layers.length===128)return;
    layers.push(token);
  }
  if(!layers.length||layers[0]==='[')return;
  const name=take(/\s*([A-Za-z_]\w*(?:\s*::\s*[A-Za-z_]\w*)*)/y);
  if(!name)return;
  const raw=name.replace(/\s/g,'');
  let child:TypeState|undefined;
  for(const layer of layers.reverse()){
    let size:number|null=null;
    if(layer==='['){
      const length=take(/\s*;\s*(\d+)\s*\]/y);
      if(!length||Number(length)>4294967295)return;
      size=Number(length);
    }else if(!take(/\s*(>)/y))return;
    const inputs={ELEMENT:child?{block:child,shadow:leaf('i32')}:{shadow:leaf(raw)}};
    child=size===null?{type:vec,inputs}:{type:array,fields:{SIZE:size},inputs};
  }
  return value.slice(offset).trim()?undefined:child;
}
export function vectorInput(value='Vec<Vec<i32>>'){
  const block=parseVector(value);
  if(!block)throw Error('Unsupported Rust vector type '+value);
  return {block,shadow:{type:vec,inputs:{ELEMENT:{shadow:leaf('i32')}}}};
}

export function readVector(input:Block|null){
  const layers:(number|null)[]=[];
  while(input&&(input.type===vec||input.type===array)){
    layers.push(input.type===vec?null:Number(input.getFieldValue('SIZE')));
    input=input.getInputTargetBlock('ELEMENT');
  }
  const name=input?.type===scalar?String(input.getFieldValue('TYPE')):'i32';
  let text=scalarPattern.test(name)?name:'i32';
  if(!layers.length)layers.push(null);
  for(const size of layers.reverse())text=size===null?'Vec<'+text+'>':'['+text+'; '+size+']';
  return text;
}
