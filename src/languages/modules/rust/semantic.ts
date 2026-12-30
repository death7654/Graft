import type {SemanticExtension,SemanticFact} from '../../semantic';

declare module '../../semantic' {
  interface SemanticPayloads {
    rust:{kind:'visibility';scope:string;declaration:string};
  }
}

export default {
  api:1,language:'rust',
  analyze(text,tree){
    const facts:SemanticFact<'rust'>[]=[];
    for(const node of tree){
      if(node.kind!=='visibility_modifier'||node.parent<0)continue;
      const visibility=text.slice(node.start,node.end);
      const restricted=/^pub\s*\(\s*(?:in\s+)?([^)]*?)\s*\)$/.exec(visibility);
      facts.push({language:'rust',span:node,payload:{
        kind:'visibility',scope:restricted?.[1]??visibility,declaration:tree[node.parent].kind
      }});
    }
    return facts;
  }
} satisfies SemanticExtension<'rust'>;
