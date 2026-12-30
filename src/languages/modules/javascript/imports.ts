import type {Node} from 'web-tree-sitter';
import type {BlockPresenceReport} from '../../contracts';

// Inspect top-level declarations only. Never evaluate a computed specifier.
function literal(node:Node|null){
  return node?.type==='string'?/^['"]([^'"\\]+)['"]$/.exec(node.text)?.[1]:undefined;
}
export function javascriptImports(root:Node,report:BlockPresenceReport){
  const stars=new Set<string>();
  for(const statement of root.namedChildren){
    if(!statement)continue;
    if(statement.type==='export_statement'){
      const source=literal(statement.childForFieldName('source'));
      if(source&&statement.children.some(child=>child?.type==='*'))stars.add(source);
    }
    if(statement.type!=='lexical_declaration')continue;
    for(const decl of statement.namedChildren){
      if(decl?.type!=='variable_declarator')continue;
      const init=decl.childForFieldName('value'),binding=decl.childForFieldName('name');
      if(!binding||init?.type!=='await_expression')continue;
      const call=init.namedChild(0);
      if(call?.type!=='call_expression'||call.childForFieldName('function')?.type!=='import')continue;
      const source=literal(call.childForFieldName('arguments')?.namedChild(0)??null);
      if(!source)continue;
      if(binding.type==='identifier')report.imports.push({source,local:binding.text,remote:'*'});
      if(binding.type==='object_pattern')for(const item of binding.namedChildren){
        if(item?.type==='shorthand_property_identifier_pattern')
          report.imports.push({source,local:item.text,remote:item.text});
        if(item?.type==='pair_pattern'){
          const key=item.childForFieldName('key'),value=item.childForFieldName('value');
          if(key?.type==='property_identifier'&&value?.type==='identifier')
            report.imports.push({source,remote:key.text,local:value.text});
        }
      }
    }
  }
  if(stars.size)report.star_exports=[...stars];
}
