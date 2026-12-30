import type {SemanticExtension,SemanticFact} from '../../semantic';

declare module '../../semantic' {
  interface SemanticPayloads {
    ruby:{kind:'inheritance';base:string}|{kind:'exceptionHandler';clause:'rescue'|'ensure'};
  }
}

export default {
  api:1,language:'ruby',
  analyze(text,tree){
    const facts:SemanticFact<'ruby'>[]=[];
    for(const span of tree){
      if(span.kind==='superclass'){
        const base=text.slice(span.start,span.end).replace(/^<\s*/,'').trim();
        if(base)facts.push({language:'ruby',span,payload:{kind:'inheritance',base}});
      }else if(span.kind==='rescue'||span.kind==='ensure'){
        // The anonymous keyword and its enclosing clause share a kind.
        if(tree[span.parent]?.kind===span.kind&&tree[span.parent].start===span.start)continue;
        facts.push({language:'ruby',span,payload:{kind:'exceptionHandler',clause:span.kind}});
      }
    }
    return facts;
  }
} satisfies SemanticExtension<'ruby'>;
