import {field,scopedChild,token,type FeatureModule} from '../../features';
import type {Node} from 'web-tree-sitter';
const nested=new Set(['function_declaration','function_expression','method_definition','arrow_function','class_declaration']);
const jsx=new Set(['jsx_element','jsx_self_closing_element']);
function name(n:Node){return field(n,'name')??(n.parent&&field(n.parent,'name'))??'';}
export default {
  blocks:{private_member:n=>n.childForFieldName('property')?.type==='private_property_identifier'},
  name:n=>n.type==='field_definition'?field(n,'property'):undefined,
  features:{
    component:n=>/^[A-Z]/.test(name(n))&&scopedChild(n,jsx,nested),
    hook:n=>/^use[A-Z0-9]/.test(name(n)),
    generator:n=>n.type!=='method_definition'||token(n,'*'),
    asynchronous:n=>token(n,'async'),
    accessor:n=>token(n,'get')||token(n,'set'),
    jsx_root:n=>!jsx.has(n.parent?.type??'')
  }
} satisfies FeatureModule;
