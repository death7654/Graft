import type {Node} from 'web-tree-sitter';
import {ancestor,field,token,type FeatureModule} from '../../features';

const vector=(n:Node)=>n.type==='generic_type'&&/^(?:(?:std|alloc)::vec::)?Vec$/.test(field(n,'type')??'');
function outerVector(n:Node){
  if(!vector(n))return false;
  const owner=n.parent?.parent;
  return !owner||!vector(owner);
}
function depth(n:Node){
  let count=0;
  for(let t:Node|null=n;t&&vector(t);t=t.childForFieldName('type_arguments')?.firstNamedChild??null)count++;
  return count;
}
const network=(n:Node)=>/^(?:NueralNetwork|NeuralNetwork)(?:<|$)/.test(field(n,n.type==='impl_item'?'type':'name')??'');
function layer(n:Node){
  const name=field(n,'name')??'';
  if(n.type==='struct_item')return /^(?:Layer|DenseLayer|ActivationLayer)$/.test(name);
  const owner=ancestor(n,'struct_item','impl_item');
  return !!owner&&network(owner)&&/^(?:layers?|add_layer|forward|activation|act_function)$/.test(name);
}
const reference=(n:Node)=>n.type!=='self_parameter'||token(n,'&');
const mutable=(n:Node)=>n.namedChildren.some(child=>child?.type==='mutable_specifier');
function transfer(n:Node){
  const value=n.childForFieldName('value')??n.childForFieldName('right');
  return value&&['identifier','index_expression','field_expression'].includes(value.type)?'By-value binding, subject to Copy':false;
}
function moveRisk(n:Node){
  const p=n.parent;
  if(!p||!['let_declaration','assignment_expression','return_expression','arguments'].includes(p.type))return false;
  if(p.type==='assignment_expression'&&p.childForFieldName('right')?.id!==n.id)return false;
  if(n.type==='unary_expression'&&!token(n,'*'))return false;
  if(n.type==='field_expression'&&!/^(?:self\.|\(\*)/.test(n.text))return false;
  return 'Possible E0507 if the value is non-Copy and the place cannot be moved from. Check with rustc.';
}
const memory=(op:string)=>(n:Node)=>{
  const name=field(n,'function');
  const arg=n.childForFieldName('arguments')?.firstNamedChild;
  return !!arg&&['std::mem::','core::mem::','mem::'].some(prefix=>name===prefix+op)&&
    (arg.type!=='reference_expression'||mutable(arg));
};
export default {
  blocks:{vector:outerVector,network_layer:n=>n.type==='field_declaration'&&layer(n)},
  name(n){
    if(n.type==='impl_item')return [field(n,'trait'),field(n,'type')].filter(Boolean).join(' for ');
    if(vector(n))return n.text;
    return undefined;
  },
  features:{
    trait_impl:n=>!!n.childForFieldName('trait'),
    act_function:n=>field(n,'name')==='ActFunction',
    neural_network:network,neural_layer:layer,
    nested_vector:n=>outerVector(n)&&depth(n)>1?'Vec depth '+depth(n):false,
    vector_literal:n=>/^(?:std::)?vec$/.test(field(n,'macro')??''),
    vector_constructor:n=>/^(?:std::vec::)?Vec(?:::.+)?::(?:new|with_capacity|from)$/.test(field(n,'function')??''),
    slice:n=>!n.childForFieldName('length'),
    index_view:n=>n.namedChild(1)?.type!=='range_expression',
    slice_view:n=>n.namedChild(1)?.type==='range_expression',
    borrow:n=>reference(n)&&!mutable(n),mutable_borrow:n=>reference(n)&&mutable(n),
    lifetime:n=>n.text,move_risk:moveRisk,ownership_transfer:transfer,
    memory_take:memory('take'),memory_replace:memory('replace'),
    result:n=>/^(?:std::result::)?Result$/.test(field(n,'type')??''),
    async_function:n=>n.namedChildren.some(c=>c?.type==='function_modifiers'&&token(c,'async')),
    move_closure:n=>token(n,'move'),
    macro_use:n=>!['vec','std::vec','println','print','eprintln','format','dbg','assert','assert_eq'].includes(field(n,'macro')??''),
  }
} satisfies FeatureModule;
