import type {SemanticExtension,SemanticFact} from '../../semantic';

declare module '../../semantic' {
  interface SemanticPayloads {
    r:{kind:'assignment';direction:'left'|'right';superassignment:boolean}|{kind:'pipeline';operator:'|>'|'%>%'};
  }
}

export default {
  api:1,language:'r',
  analyze(text,tree){
    const facts:SemanticFact<'r'>[]=[];
    for(const span of tree){
      if(tree[span.parent]?.kind!=='binary_operator'||span.end-span.start>3)continue;
      const op=text.slice(span.start,span.end);
      if(op==='|>'||op==='%>%'){
        facts.push({language:'r',span,payload:{kind:'pipeline',operator:op}});
      }else if(op==='<-'||op==='->'||op==='<<-'||op==='->>'){
        facts.push({language:'r',span,payload:{kind:'assignment',
          direction:op.startsWith('<')?'left':'right',superassignment:op.length===3}});
      }
    }
    return facts;
  }
} satisfies SemanticExtension<'r'>;
