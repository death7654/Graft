import type {SemanticExtension,SemanticFact} from '../../semantic';

declare module '../../semantic' {
  interface SemanticPayloads {
    cpp:{kind:'access';scope:'public'|'private'|'protected';declaration:string};
  }
}

export default {
  api:1,language:'cpp',
  analyze(text,tree){
    const facts:SemanticFact<'cpp'>[]=[];
    for(const span of tree){
      if(span.kind!=='access_specifier')continue;
      const body=tree[span.parent];
      if(body?.kind!=='field_declaration_list')continue;
      const scope=text.slice(span.start,span.end);
      if(scope!=='public'&&scope!=='private'&&scope!=='protected')continue;
      facts.push({language:'cpp',span,payload:{kind:'access',scope,declaration:tree[body.parent].kind}});
    }
    return facts;
  }
} satisfies SemanticExtension<'cpp'>;
