import type {SemanticExtension,SemanticFact} from '../../semantic';

declare module '../../semantic' {
  interface SemanticPayloads {
    csharp:{kind:'attributes';declaration:string;source:string};
  }
}

export default {
  api:1,language:'csharp',
  analyze(text,tree){
    const facts:SemanticFact<'csharp'>[]=[];
    for(const span of tree){
      if(span.kind!=='attribute_list'||span.parent<0)continue;
      facts.push({language:'csharp',span,payload:{kind:'attributes',declaration:tree[span.parent].kind,
        source:text.slice(span.start,span.end)}});
    }
    return facts;
  }
} satisfies SemanticExtension<'csharp'>;
