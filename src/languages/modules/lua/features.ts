import {field,type FeatureModule} from '../../features';
export default {
  blocks:{module_table:n=>n.parent?.parent?.type==='return_statement'&&n.parent.parent.parent?.type==='chunk'},
  features:{
    method:n=>n.parent?.type==='function_declaration',
    varargs:n=>n.parent?.type==='parameters',
    module_export:n=>n.parent?.type==='chunk',
    module_import:n=>field(n,'name')==='require'&&n.parent?.type==='expression_list',
    metamethod:n=>/(^|[.:])__\w+$/.test(field(n,'name')??''),
    table_record:n=>n.namedChildren.some(c=>!!c?.childForFieldName('name')),
    resource_binding:n=>n.firstNamedChild?.text==='close'
  }
} satisfies FeatureModule;
