export type DocumentText={path:string;text:string;file:number;attachment:boolean};
export type TextHit=Omit<DocumentText,'text'>&{line:number;excerpt:string};

// Yield between batches, including files which contain no matches.
export async function textMatches(files:DocumentText[],query:string,offset:number,signal:AbortSignal){
  const needle=query.trim().toLowerCase(),hits:TextHit[]=[];
  if(!needle)return hits;
  let budget=0;
  for(const {path,text,file,attachment} of files){
    let line=0;
    for(let start=0;start<text.length;){
      if(signal.aborted)return [];
      const newline=text.indexOf('\n',start);
      const end=newline<0?text.length:newline;
      const row=text.slice(start,end);
      const at=row.toLowerCase().indexOf(needle);
      line++;
      if(at>=0&&offset--<=0){
        hits.push({file,attachment,path,line,excerpt:row.slice(Math.max(0,at-50),at+130).trim()});
        if(hits.length===41)return hits;
      }
      budget+=end-start+1;
      start=end+1;
      if(budget>262144){
        await new Promise<void>(resume=>setTimeout(resume,0));
        budget=0;
      }
    }
  }
  return hits;
}
