// A session keeps only bounded statement anchors, never an old parser tree.
export type Anchor={key:string;label:string;ordinal:number};
type Candidate=Pick<Anchor,'key'|'label'>;
export type IdentityIndex=ReadonlyArray<Anchor>;

export function reconcile(current:Candidate[],previous:IdentityIndex=[]):Anchor[]{
  const buckets=new Map<string,Map<string,number[]>>();
  const remaining=new Map<string,number[]>();
  const next=new Map<string,number>();
  for(let i=previous.length-1;i>=0;i--){
    const {key,label,ordinal}=previous[i];
    if(!buckets.has(key))buckets.set(key,new Map());
    const labels=buckets.get(key)!;
    if(!labels.has(label))labels.set(label,[]);
    labels.get(label)!.push(ordinal);
    next.set(key,Math.max(next.get(key)??0,ordinal+1));
  }
  // Reserve unchanged sites before assigning identities to insertions or edits.
  const matches=current.map(({key,label})=>buckets.get(key)?.get(label)?.pop());
  for(const [key,labels] of buckets){
    const unused:number[]=[];
    for(const ordinals of labels.values())for(const n of ordinals)unused.push(n);
    remaining.set(key,unused);
  }
  return current.map(({key,label},i)=>{
    let ordinal=matches[i]??remaining.get(key)?.pop();
    if(ordinal===undefined){
      ordinal=next.get(key)??0;
      next.set(key,ordinal+1);
    }
    return {key,label,ordinal};
  });
}
