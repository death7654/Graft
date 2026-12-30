import type {Span} from './sourceIR';

// Half-open spans may overlap and may have the same start. Preserve the
// original visitation order for clients that select the first (inner) site.
// Most parses never query byte positions, so build only on first use.
export function spanLookup<T>(values:readonly T[],spanOf:(value:T)=>Span|undefined){
  const rows:{order:number;start:number;end:number;maxEnd:number}[]=[];
  let built=false;
  return (byte:number):T[]=>{
    if(!Number.isSafeInteger(byte)||byte<0)return [];
    if(!built){
      values.forEach((item,order)=>{
        const span=spanOf(item);
        if(span&&span.byteStart<span.byteEnd)
          rows.push({order,start:span.byteStart,end:span.byteEnd,maxEnd:0});
      });
      rows.sort((a,b)=>a.start-b.start);
      // The midpoint of each range stores the maximum end in its subtree.
      // A long enclosing function cannot keep unrelated sibling ranges live.
      function build(lo:number,hi:number):number{
        if(lo>=hi)return 0;
        const mid=(lo+hi)>>>1;
        const row=rows[mid];
        return row.maxEnd=Math.max(row.end,build(lo,mid),build(mid+1,hi));
      }
      build(0,rows.length);
      built=true;
    }
    const found:number[]=[];
    function query(lo:number,hi:number){
      if(lo>=hi||rows[lo].start>byte)return;
      const mid=(lo+hi)>>>1;
      const row=rows[mid];
      if(row.maxEnd<=byte)return;
      query(lo,mid);
      if(row.start<=byte){
        if(byte<row.end)found.push(row.order);
        query(mid+1,hi);
      }
    }
    query(0,rows.length);
    return found.sort((a,b)=>a-b).map(i=>values[i]);
  };
}
