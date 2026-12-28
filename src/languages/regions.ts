// Lossless source fallback. Offsets are UTF-16 and ranges are half-open.
export type Region = {start:number;end:number;line:number;last:number;kind:string;title:string};
export type Header = {prefix:string;kind:string};
const standard:Header[]=[
  ...['function','def','fn','func','fun','sub','procedure','proc','method'].map(prefix=>({prefix,kind:'Function'})),
  ...['class','struct','enum','interface','trait','type','record'].map(prefix=>({prefix,kind:'Type'})),
  ...['import','using','require','include','module','package','namespace','use'].map(prefix=>({prefix,kind:'Module'})),
  ...['SELECT','CREATE','WITH','INSERT','UPDATE','DELETE'].map(prefix=>({prefix,kind:'Query'})),
];
export function sourceRegions(text:string,extra:Header[]=[]):Region[]{
  const rules=new Map<string,string>();
  for(const {prefix,kind} of [...standard,...extra]){
    if(!prefix||prefix.length>64||/\s/.test(prefix)||!kind.trim())throw Error('Use a single leading word and a block label.');
    rules.set(prefix.toLowerCase(),kind);
  }
  const out:Region[]=[];
  let line=1,start=0,blank=false;
  for(const m of text.matchAll(/\r\n?|\n|$/g)){
    const end=m.index!+m[0].length;
    if(end===start&&out.length)break;
    const raw=text.slice(start,m.index);
    const title=raw.trim().slice(0,140);
    const head=title.replace(/^(?:(?:pub|async|public|export|private|static|final|open)\s+)+/i,'').split(/[\s(]/,1)[0].toLowerCase();
    const kind=rules.get(head);
    const prev=out[out.length-1];
    // Bound metadata even for inputs made entirely of short headers.
    if(!prev||line-prev.line>=80||(out.length<20000&&title&&(kind||blank||!prev.title))){
      out.push({start,end,line,last:line,kind:kind??'Source',title});
    }else{prev.end=end;prev.last=line;}
    blank=!title;start=end;line++;
  }
  return out;
}

// A textarea normalizes newline sequences. Restore the untouched prefix and suffix verbatim.
export function replaceRegion(text:string,r:Region,draft:string){
  const old=text.slice(r.start,r.end);
  const normalized=old.replace(/\r\n?/g,'\n');
  const next=draft.replace(/\r\n?/g,'\n');
  if(normalized===next)return text;
  let a=0,b=normalized.length,c=next.length;
  while(a<b&&a<c&&normalized[a]===next[a])a++;
  while(b>a&&c>a&&normalized[b-1]===next[c-1]){b--;c--;}
  const offset=(n:number)=>{
    let i=0;
    while(n-->0){if(old[i]==='\r'&&old[i+1]==='\n')i++;i++;}
    return i;
  };
  const newline=old.match(/\r\n?|\n/)?.[0]??text.match(/\r\n?|\n/)?.[0]??'\n';
  return text.slice(0,r.start+offset(a))+next.slice(a,c).replace(/\n/g,newline)+text.slice(r.start+offset(b));
}
