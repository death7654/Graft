import type {SemanticExtension,SemanticFact} from '../../semantic';

declare module '../../semantic' {
  interface SemanticPayloads {
    java:{kind:'annotation';name:string;arguments:boolean};
  }
}

export default {
  api:1,language:'java',
  analyze(text,tree){
    const facts:SemanticFact<'java'>[]=[];
    for(const span of tree){
      if(span.kind!=='annotation'&&span.kind!=='marker_annotation')continue;
      const name=/^@\s*([^\s(]+)/u.exec(text.slice(span.start,span.end))?.[1];
      if(name)facts.push({language:'java',span,payload:{kind:'annotation',name,arguments:span.kind==='annotation'}});
    }
    return facts;
  }
} satisfies SemanticExtension<'java'>;
