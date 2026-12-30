import type {SemanticExtension,SemanticFact} from '../../semantic';

declare module '../../semantic' {
  interface SemanticPayloads {
    javascript:{kind:'privateMember';name:string;member:'method'|'field'}|{kind:'staticInitializer'};
  }
}

export default {
  api:1,language:'javascript',
  analyze(text,tree){
    const facts:SemanticFact<'javascript'>[]=[];
    for(const span of tree){
      if(span.kind==='class_static_block'){
        facts.push({language:'javascript',span,payload:{kind:'staticInitializer'}});
        continue;
      }
      if(span.kind!=='private_property_identifier')continue;
      const parent=tree[span.parent]?.kind;
      if(parent!=='field_definition'&&parent!=='method_definition')continue;
      facts.push({language:'javascript',span,payload:{kind:'privateMember',name:text.slice(span.start,span.end),
        member:parent==='field_definition'?'field':'method'}});
    }
    return facts;
  }
} satisfies SemanticExtension<'javascript'>;
