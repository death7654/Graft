import type {ConcreteNode,Span} from './sourceIR';

// Language modules augment this map with their own discriminated payloads.
export interface SemanticPayloads {}
type Language=keyof SemanticPayloads;
export type SemanticFact<L extends Language=Language>={
  [K in L]:{language:K;span:Span;payload:SemanticPayloads[K]}
}[L];
export interface SemanticExtension<L extends Language>{
  readonly api:1;
  readonly language:L;
  analyze(text:string,tree:readonly Readonly<ConcreteNode>[]):SemanticFact<L>[];
}

const extensions=import.meta.glob('./modules/*/semantic.ts',{eager:true,import:'default'}) as
  Record<string,SemanticExtension<Language>>;

export const semanticLanguages=Object.freeze(Object.values(extensions).map(ext=>ext.language).sort());

export function analyzeSyntax(language:string,text:string,tree:ConcreteNode[],
  sourceSpan:(start:number,end:number)=>Span){
  const extension=extensions['./modules/'+language+'/semantic.ts'];
  if(!extension)return [];
  if(extension.api!==1||extension.language!==language)throw Error('Incompatible semantic extension for '+language);
  const facts=extension.analyze(text,tree);
  if(!Array.isArray(facts))throw Error('Expected semantic facts for '+language);
  const seen=new Set<string>();
  for(const fact of facts){
    const {start,end,byteStart,byteEnd}=fact.span;
    if(fact.language!==language||typeof fact.payload.kind!=='string'||!fact.payload.kind.trim()||
      ![start,end,byteStart,byteEnd].every(Number.isSafeInteger)||
      start<0||end<start||end>text.length||byteStart<0||byteEnd<byteStart||byteEnd>(tree[0]?.byteEnd??0))
      throw Error('Invalid semantic fact for '+language);
    const expected=sourceSpan(start,end);
    if(start===end||expected.byteStart!==byteStart||expected.byteEnd!==byteEnd)
      throw Error('Inconsistent semantic source span for '+language);
    const key=start+':'+end+':'+JSON.stringify(fact.payload);
    if(seen.has(key))throw Error('Duplicate semantic fact for '+language);
    seen.add(key);
  }
  return facts;
}
