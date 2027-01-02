import {spawnSync} from 'node:child_process';
import {existsSync,readdirSync,rmSync} from 'node:fs';
import {join} from 'node:path';

const win=process.platform==='win32';
export const rustCompileMs=90000;
export function cleanupNativeFixture(dir:string){
  // Windows can briefly keep a newly executed binary open after process exit.
  rmSync(dir,{recursive:true,force:true,maxRetries:10,retryDelay:100});
}
const names:Record<string,string[]>={
  lua:['lua','lua5.4','lua54'],ruby:['ruby'],r:['Rscript'],java:['java'],
  c:['gcc','clang'],cpp:['g++','clang++'],rust:['rustc'],
  python:win?['python','python3']:['python3','python'],
  javascript:[process.execPath],typescript:[process.execPath]
};
const cache=new Map<string,string|undefined>();
function installed(folder:string,pattern:RegExp,file:string){
  if(!win||!process.env.ProgramFiles)return [];
  const root=join(process.env.ProgramFiles,folder);
  try{
    return readdirSync(root,{withFileTypes:true})
      .filter(item=>item.isDirectory()&&pattern.test(item.name))
      .map(item=>item.name).sort((a,b)=>b.localeCompare(a,'en',{numeric:true}))
      .map(name=>join(root,name,'bin',file)).filter(existsSync);
  }catch{return [];}
}
function candidates(id:string){
  const override=process.env['GRAFT_'+(id==='r'?'RSCRIPT':id.toUpperCase())];
  if(override)return [override];
  const list=[...(names[id]??[])];
  if(id==='java'){
    if(process.env.JAVA_HOME)list.unshift(join(process.env.JAVA_HOME,'bin',win?'java.exe':'java'));
    list.push(...installed('Java',/^jdk-?\d/i,'java.exe'));
  }
  if(id==='r'){
    if(process.env.R_HOME)list.unshift(join(process.env.R_HOME,'bin',win?'Rscript.exe':'Rscript'));
    list.push(...installed('R',/^R-\d/i,'Rscript.exe'));
  }
  return list;
}
export function nativeTool(id:string){
  if(cache.has(id))return cache.get(id);
  const choices=candidates(id);
  const tool=choices.find(cmd=>{
    const probe=spawnSync(cmd,[id==='lua'?'-v':'--version'],{timeout:id==='rust'?30000:5000,encoding:'utf8',windowsHide:true});
    if(id==='rust'&&probe.status!==0&&(probe.error as NodeJS.ErrnoException|undefined)?.code!=='ENOENT'){
      throw Error(`Rust compiler probe failed (${cmd} --version): ${probe.error?.message??probe.signal??probe.status} ${probe.stderr??''}`);
    }
    if(probe.status!==0)return false;
    if(id==='java'){
      // Java single-file source launch needs a compiler and Java 11+.
      const major=/^(?:java|openjdk)\s+(\d+)/m.exec(probe.stdout);
      if(!major||Number(major[1])<11)return false;
      const modules=spawnSync(cmd,['--list-modules'],{timeout:5000,encoding:'utf8',windowsHide:true});
      return modules.status===0&&/^jdk\.compiler@/m.test(modules.stdout);
    }
    return true;
  });
  if(!tool)missingRuntime(id,choices.join(', '));
  cache.set(id,tool);
  return tool;
}
export function missingRuntime(id:string,detail:string){
  const message='Missing native coverage for '+id+' ('+detail+')';
  if(process.env.GRAFT_REQUIRE_NATIVE==='1')throw Error(message);
  console.warn(message);
}
