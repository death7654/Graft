import {field,type FeatureModule} from '../../features';
import type {Node} from 'web-tree-sitter';
const op=(n:Node)=>field(n,'operator')??n.child(1)?.text;
export default {
  features:{
    pipeline:n=>['|>','%>%'].includes(op(n)??'')&&!['|>','%>%'].includes(n.parent?op(n.parent)??'':''),
    lexical_superassignment:n=>['<<-','->>'].includes(op(n)??''),
    right_assignment:n=>['->','->>'].includes(op(n)??''),
    variadic:n=>n.parent?.type==='parameter',
    module_import:n=>['library','require'].includes(field(n,'function')??'')&&n.parent?.type==='program',
    s4_class:n=>['setClass','methods::setClass'].includes(field(n,'function')??'')&&n.parent?.type==='program',
    s3_method:n=>!!n.parent&&/^\w+\.\w+/.test(field(n.parent,'lhs')??''),
    lambda:n=>n.text.startsWith('\\'),
    namespace_access:n=>field(n,'lhs')??true
  }
} satisfies FeatureModule;
