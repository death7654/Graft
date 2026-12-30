import type {SemanticExtension,SemanticFact} from '../../semantic';

declare module '../../semantic' {
  interface SemanticPayloads {
    c:{kind:'include';target:string;lookup:'system'|'local'};
  }
}

export default {
  api:1,language:'c',
  analyze(text,tree){
    const facts:SemanticFact<'c'>[]=[];
    for(const span of tree){
      if(span.kind!=='preproc_include')continue;
      // Macro-expanded paths require a preprocessor. Only classify literal paths.
      const match=/^#\s*include\s*(?:<([^>\r\n]+)>|"([^"\r\n]+)")/.exec(text.slice(span.start,span.end));
      if(!match)continue;
      facts.push({language:'c',span,payload:{kind:'include',target:match[1]??match[2],
        lookup:match[1]?'system':'local'}});
    }
    return facts;
  }
} satisfies SemanticExtension<'c'>;
