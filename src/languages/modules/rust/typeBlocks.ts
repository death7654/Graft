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
  let raw=value.replace(/\s+/g,'');
  if(!raw.startsWith('Vec<'))return;
  const layers:(number|null)[]=[];
  while(layers.length<128){
    if(raw.startsWith('Vec<')&&raw.endsWith('>')){
      layers.push(null);raw=raw.slice(4,-1);
    }else if(raw.startsWith('[')&&raw.endsWith(']')){
      const sep=raw.lastIndexOf(';'),size=raw.slice(sep+1,-1);
      if(sep<2||!/^\d+$/.test(size)||Number(size)>4294967295)return;
      layers.push(Number(size));raw=raw.slice(1,sep);
    }else break;
  }
  if(!scalarPattern.test(raw))return;
  let child:TypeState|undefined;
  for(const size of layers.reverse()){
    const inputs={ELEMENT:child?{block:child,shadow:leaf('i32')}:{shadow:leaf(raw)}};
    child=size===null?{type:vec,inputs}:{type:array,fields:{SIZE:size},inputs};
  }
  return child;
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
