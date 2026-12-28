import {execFileSync} from 'node:child_process';
import {opendir,readFile,stat} from 'node:fs/promises';
import {basename,dirname,extname,join} from 'node:path';

export function revision(file,ref='HEAD') {
  if(!/^[a-zA-Z0-9_][\w./~-]*$/.test(ref)||ref.includes('..')) throw Error('Use a local commit, branch or tag.');
  return execFileSync('git',['--no-pager','--no-lazy-fetch','show',ref+':./'+basename(file)],{
    cwd:dirname(file),encoding:'utf8',timeout:10000,maxBuffer:8*1024*1024,
    env:{...process.env,GIT_OPTIONAL_LOCKS:'0',GIT_TERMINAL_PROMPT:'0'}
  });
}

export async function* sources(root,languages) {
  const extensions=new Map();
  for(const lang of languages) for(const ext of [lang.fileExtension,...lang.extensions??[]]) {
    if(!extensions.has(ext.toLowerCase())) extensions.set(ext.toLowerCase(),lang);
  }
  const queue=[''];
  for(let i=0;i<queue.length;i++) {
    const dir=await opendir(join(root,queue[i]));
    for await(const entry of dir) {
      if(entry.isSymbolicLink()||entry.name.startsWith('.'))continue;
      const path=queue[i]+entry.name;
      if(entry.isDirectory()) {
        if(!['node_modules','dist','build','venv','target','__pycache__'].includes(entry.name))queue.push(path+'/');
        continue;
      }
      if(!entry.isFile())continue;
      const lang=extensions.get(extname(path).slice(1).toLowerCase());
      if(!lang)continue;
      try {
        const absolute=join(root,path);
        if((await stat(absolute)).size>500000)throw Error('File exceeds 500000 bytes');
        const source=await readFile(absolute,'utf8');
        yield {path,lang,source};
      } catch(e){yield {path,lang,reason:e.message};}
    }
  }
}

export async function analyzeFolder(root,tools) {
  const {languages,parse,complexity,resolve,index}=tools;
  const files=[],summary=[],skipped=[];
  for await(const {path,lang,source,reason} of sources(root,languages)) {
    if(reason) {skipped.push({path,reason});continue;}
    try {
      const parsed=parse(source,lang);
      if(!parsed.prog)throw Error('Line '+parsed.error.line+' - '+parsed.error.msg);
      const cost=complexity(parsed.prog);
      files.push({name:path,program:parsed.prog});
      summary.push({path,language:lang.id,time:cost.time,space:cost.space});
    } catch(e){skipped.push({path,reason:e.message});}
  }
  const groups=Map.groupBy(summary.map((item,i)=>({...item,file:files[i]})),x=>x.language);
  const calls=[];
  for(const group of groups.values()) {
    const {calls:edges}=resolve(group.map(x=>x.file));
    for(const c of edges)calls.push({source:group[c.file].path,name:c.name,block:c.block,status:c.status,
      target:c.target?group[c.target.file].path:null});
  }
  calls.sort((a,b)=>a.source.localeCompare(b.source));
  return {files:summary.sort((a,b)=>a.path.localeCompare(b.path)),occurrences:index(files).count,calls,skipped};
}
