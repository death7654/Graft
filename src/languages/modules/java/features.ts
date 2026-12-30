import type {Node} from 'web-tree-sitter';
import {field,type FeatureModule} from '../../features';
export default {
  name:n=>n.type==='package_declaration'?n.firstNamedChild?.text:undefined,
  features:{
    inheritance:n=>n.text,
    constructor:(n:Node)=>field(n,'name')??true,
    checked_exceptions:n=>n.text
  }
} satisfies FeatureModule;
