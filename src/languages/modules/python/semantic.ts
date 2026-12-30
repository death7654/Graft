import type {SemanticExtension,SemanticFact} from '../../semantic';

declare module '../../semantic' {
  interface SemanticPayloads {
    python:{kind:'decorator';expression:string;declaration:'class_definition'|'function_definition';name:string};
  }
}

export default {
  api:1,language:'python',
  analyze(text,tree){
    const facts:SemanticFact<'python'>[]=[];
    const decorators=new Map<number,number[]>();
    const declarations=new Map<number,number>();
    tree.forEach((node,index)=>{
      const parent=tree[node.parent];
      if(parent?.kind==='decorated_definition'){
        if(node.kind==='decorator'){
          if(!decorators.has(node.parent))decorators.set(node.parent,[]);
          decorators.get(node.parent)!.push(index);
        }else if(node.kind==='function_definition'||node.kind==='class_definition'){
          declarations.set(index,node.parent);
        }
      }
      const owner=declarations.get(node.parent);
      if(owner===undefined||node.kind!=='identifier')return;
      const declaration=parent.kind;
      if(declaration!=='class_definition'&&declaration!=='function_definition')return;
      const name=text.slice(node.start,node.end);
      for(const i of decorators.get(owner)??[]){
        const span=tree[i];
        facts.push({language:'python',span,payload:{kind:'decorator',name,declaration,
          expression:text.slice(span.start+1,span.end).trim()}});
      }
      declarations.delete(node.parent);
    });
    return facts;
  }
} satisfies SemanticExtension<'python'>;
