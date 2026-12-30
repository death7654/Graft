import type {SemanticExtension,SemanticFact} from '../../semantic';

declare module '../../semantic' {
  interface SemanticPayloads {
    lua:{kind:'bindingAttribute';attribute:'close'|'const'}|{kind:'method';receiver:string;name:string};
  }
}

export default {
  api:1,language:'lua',
  analyze(text,tree){
    const facts:SemanticFact<'lua'>[]=[];
    for(const span of tree){
      if(span.kind==='attribute'){
        const attribute=text.slice(span.start,span.end).replace(/[<>\s]/g,'');
        if(attribute==='close'||attribute==='const')facts.push({language:'lua',span,payload:{kind:'bindingAttribute',attribute}});
      }else if(span.kind==='method_index_expression'&&tree[span.parent]?.kind==='function_declaration'){
        const signature=text.slice(span.start,span.end);
        const colon=signature.lastIndexOf(':');
        if(colon>0)facts.push({language:'lua',span,payload:{kind:'method',
          receiver:signature.slice(0,colon).trim(),name:signature.slice(colon+1).trim()}});
      }
    }
    return facts;
  }
} satisfies SemanticExtension<'lua'>;
