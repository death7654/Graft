import {syntaxOf} from './syntax';
import { importInBatches,languageIndex,type Imported,type Picked } from './importProject';
import { loadSyntax } from './syntaxAssets';
import { setCustomIndex } from './customInfo';
import { ImportCache } from './importCache';
import type { ImportJob } from './background';


const cache=new ImportCache();
let pending:Extract<ImportJob,{kind:'begin'}>|undefined;
let input:Picked[]=[];
let output:Generator<Imported>|undefined;

// Acknowledge each batch before cloning the next. One oversized file can
// still exceed the target, but never shares a batch with another file.
function* chunks(result:Imported){
  let f=0,o=0,r=0,x=0;
  do{
    const part:Imported={active:result.active,language:result.language,files:[],other:[],reports:[],references:[]};
    let cost=0;
    while(f<result.files.length&&part.files.length<32&&cost<256000){
      const file=result.files[f];
      const weight=file.program.length*100+(file.original?.text.length??0);
      if(cost&&cost+weight>256000)break;
      part.files.push(file);
      cost+=weight;
      f++;
    }
    while(o<result.other.length&&part.other.length<32&&cost<256000){
      const attachment=result.other[o];
      if(cost&&cost+attachment.text.length>256000)break;
      cost+=attachment.text.length;
      part.other.push(attachment);
      o++;
    }
    part.reports=result.reports.slice(r,r+16);
    part.references=result.references.slice(x,x+1024);
    r+=part.reports.length;
    x+=part.references.length;
    yield part;
  }while(f<result.files.length||o<result.other.length||r<result.reports.length||x<result.references.length);
}
function deliver(){
  const part=output?.next();
  if(!part||part.done){output=undefined;self.postMessage({done:true});}
  else self.postMessage({chunk:part.value});
}
self.onmessage=async({data}:MessageEvent<ImportJob>)=>{
  try {
    if(data.kind==='next'){deliver();return;}
    if(data.kind==='begin'){pending=data;input=[];self.postMessage({ready:true});return;}
    input.push(...data.files);
    if(!data.last){self.postMessage({ready:true});return;}
    if(!pending)throw Error('Missing import settings');
    const {languages,preferred}=pending;
    const files=input;
    pending=undefined;
    input=[];
    const prefer=languages.find(l=>l.id===preferred);
    const index=languageIndex(prefer?[prefer,...languages]:languages);
    const needed=new Set<string>();
    for(const file of files){
      const pack=index.get(file.path.slice(file.path.lastIndexOf('.')+1).toLowerCase());
      const grammar=pack&&syntaxOf(pack)?.grammar;
      if(grammar&&file.text.length<=500_000)needed.add(grammar);
    }
    await loadSyntax(undefined,needed);
    setCustomIndex(languages);
    const result=await importInBatches(files,languages,prefer,undefined,
      count=>self.postMessage({count}),cache.reader(languages));
    output=result?chunks(result):undefined;
    deliver();
  } catch(e) { self.postMessage({error:String(e)}); }
};
