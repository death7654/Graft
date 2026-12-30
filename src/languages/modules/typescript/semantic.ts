import type {SemanticExtension,SemanticFact} from '../../semantic';

declare module '../../semantic' {
  interface SemanticPayloads {
    typescript:{kind:'typeDeclaration';form:'interface'|'alias';name:string}|{kind:'typeParameter';name:string;declaration:string}|{kind:'satisfies'};
  }
}

export default {
  api:1,language:'typescript',
  analyze(text,tree){
    const facts:SemanticFact<'typescript'>[]=[];
    const named=new Set<number>();
    for(const span of tree){
      if(span.kind==='SatisfiesExpression'){
        facts.push({language:'typescript',span,payload:{kind:'satisfies'}});
        continue;
      }
      if(span.kind!=='Identifier'||named.has(span.parent))continue;
      const owner=tree[span.parent];
      if(!owner)continue;
      if(owner.kind==='TypeParameter'){
        facts.push({language:'typescript',span,payload:{kind:'typeParameter',
          name:text.slice(span.start,span.end),declaration:tree[owner.parent]?.kind??'unknown'}});
      }else if(owner.kind==='InterfaceDeclaration'||owner.kind==='TypeAliasDeclaration'){
        facts.push({language:'typescript',span,payload:{kind:'typeDeclaration',
          form:owner.kind==='InterfaceDeclaration'?'interface':'alias',name:text.slice(span.start,span.end)}});
      }else continue;
      named.add(span.parent);
    }
    return facts;
  }
} satisfies SemanticExtension<'typescript'>;
