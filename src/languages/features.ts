import type {Node} from 'web-tree-sitter';
export type Rule=(node:Node)=>boolean|string;
export type FeatureModule={
  // These callbacks refine named AST candidates, never scan unparsed source.
  blocks?:Record<string,Rule>;
  features:Record<string,Rule>;
  name?:(node:Node)=>string|undefined;
};
export const field=(node:Node,key:string)=>node.childForFieldName(key)?.text;
export const token=(node:Node,value:string)=>node.children.some(c=>c?.type===value);
export function ancestor(node:Node,...kinds:string[]){
  for(let p=node.parent;p;p=p.parent)if(kinds.includes(p.type))return p;
  return null;
}
export function scopedChild(node:Node,kinds:Set<string>,stop:Set<string>){
  // web-tree-sitter caches this array on the node. Traversal must not consume it.
  const stack=[...node.namedChildren];
  while(stack.length){
    const n=stack.pop();
    if(!n||stop.has(n.type))continue;
    if(kinds.has(n.type))return true;
    for(const c of n.namedChildren)stack.push(c);
  }
  return false;
}
