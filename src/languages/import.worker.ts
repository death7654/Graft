import {syntaxOf} from './syntax';
import { importInBatches,languageIndex } from './importProject';
import { loadSyntax } from './syntaxAssets';
import { setCustomIndex } from './customInfo';
import { ImportCache } from './importCache';
import type { ImportJob } from './background';


const cache=new ImportCache();
self.onmessage=async({data}:MessageEvent<ImportJob>)=>{
  try {
    const {files,languages,preferred}=data;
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
    self.postMessage({result});
  } catch(e) { self.postMessage({error:String(e)}); }
};
