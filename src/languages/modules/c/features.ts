import type {FeatureModule} from '../../features';
export default {
  features:{
    function_pointer:n=>n.childForFieldName('declarator')?.type==='parenthesized_declarator'&&
      n.childForFieldName('declarator')?.firstNamedChild?.type==='pointer_declarator',
    pointer:n=>n.parent?.type!=='parenthesized_declarator'
  }
} satisfies FeatureModule;
