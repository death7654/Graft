import type {Node} from 'web-tree-sitter';
import {ancestor,field,token,type FeatureModule} from '../../features';

function templateName(n:Node){
  const qualifier=n.parent?.type==='qualified_identifier'?field(n.parent,'scope'):undefined;
  if(qualifier&&qualifier!=='std')return '';
  return field(n,'name')??'';
}
const smart=(n:Node)=>['unique_ptr','shared_ptr','weak_ptr'].includes(templateName(n));
const guard=(n:Node)=>['lock_guard','unique_lock','scoped_lock','shared_lock'].includes(templateName(n));
function lifecycle(n:Node){
  if(n.childForFieldName('type'))return;
  const fn=n.childForFieldName('declarator');
  if(fn?.type!=='function_declarator')return;
  const id=field(fn,'declarator')??'';
  const parts=id.split('::');
  const name=parts.pop();
  const owner=ancestor(n,'class_specifier','struct_specifier','union_specifier');
  const type=parts.pop()?.replace(/<.*>$/,'')??(owner&&field(owner,'name'));
  if(!type)return;
  if(name===type)return 'constructor';
  if(name==='~'+type)return 'destructor';
}
function raii(n:Node){
  const members=n.childForFieldName('body')?.namedChildren??[];
  for(const member of members){
    if(!member)continue;
    if(lifecycle(member)==='destructor')return 'Destructor controls object lifetime';
    const t=member.childForFieldName('type');
    const base=t?.type==='qualified_identifier'?t.childForFieldName('name'):t;
    if(base?.type==='template_type'&&(smart(base)||guard(base)))return 'Scoped resource member';
  }
  return false;
}
export default {
  blocks:{smart_pointer:smart},
  name(n){
    if(smart(n))return n.text;
    if(n.type==='template_declaration'){
      const decl=n.lastNamedChild;
      return decl?field(decl,'name')??decl.type:undefined;
    }
    return undefined;
  },
  features:{
    virtual_dispatch:n=>token(n,'virtual')?'Virtual dispatch declaration, ABI layout unknown':false,
    override:n=>n.text==='override',
    constructor:(n:Node)=>lifecycle(n)==='constructor',destructor:n=>lifecycle(n)==='destructor',
    raii,resource_guard:guard,reference:n=>token(n,'&'),rvalue_reference:n=>token(n,'&&'),
    kernel:n=>/^(?:sycl|cuda|hip|opencl)::(?:kernel|global)$/.test(n.text.replace(/\s+/g,'')),
    explicit_specialization:n=>field(n,'parameters')?.replace(/\s/g,'')==='<>',
    smart_factory:n=>/^(?:std::)?make_(?:unique|shared)(?:<.*>)?$/.test(field(n,'function')??''),
  }
} satisfies FeatureModule;
