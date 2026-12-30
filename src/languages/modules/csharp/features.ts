import type {Node} from 'web-tree-sitter';
import {field,type FeatureModule} from '../../features';
export default {
  name:n=>n.type==='event_field_declaration'?n.lastNamedChild?.lastNamedChild?.firstNamedChild?.text:undefined,
  features:{
    asynchronous:n=>n.namedChildren.some(c=>c?.type==='modifier'&&c.text==='async'),
    inheritance:n=>n.text,
    constructor:(n:Node)=>field(n,'name')??true
  }
} satisfies FeatureModule;
