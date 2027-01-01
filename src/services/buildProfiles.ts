export type Folder={session:number;path:string;tools:[string,string][];manifests:[string,string][];files:string[];partial:boolean;shell:string};
export type Profile={path:string;folder:string;tool:string;targets:string[];includes:string[];libraries:string[];edges:[string,string][];issues:string[]};
const words=(s:string)=>s.match(/"[^"]+"|[^\s;]+/g)?.map(x=>x.replace(/^"|"$/g,''))??[];
const unique=(items:string[])=>[...new Set(items)];
function relative(s:string){
  const parts:string[]=[];
  for(const part of s.split('/')){
    if(part==='..'){if(!parts.length)return;parts.pop();}
    else if(part&&part!=='.')parts.push(part);
  }
  return parts.join('/');
}
export function discover(root:Folder):Profile[]{
  const tools=new Map(root.tools),files=new Set(root.files);
  const dirs=new Set<string>(['']);
  for(const f of files){
    let i=f.lastIndexOf('/');
    while(i>0){dirs.add(f.slice(0,i));i=f.lastIndexOf('/',i-1);}
  }
  return root.manifests.map(([path,source])=>{
    const folder=path.slice(0,Math.max(0,path.lastIndexOf('/')));
    const cargo=path.endsWith('Cargo.toml'),cmake=path.endsWith('CMakeLists.txt');
    const tool=cargo?'cargo':cmake?'cmake':tools.has('mingw32-make')&&!tools.has('make')?'mingw32-make':'make';
    const targets:string[]=[],includes:string[]=[],libraries:string[]=[],issues:string[]=[],edges:[string,string][]=[];
    const rootNode=path;
    const check=(s:string,dir=false)=>{
      if(!s||/[$%*:]|^\//.test(s)){issues.push('Resolve at build time · '+s);return;}
      const name=relative(folder+'/'+s);
      if(name===undefined||!(dir?dirs:files).has(name))issues.push((root.partial?'Not indexed · ':'Missing or generated · ')+s);
    };
    if(!tools.has(tool))issues.push('Not found on PATH · '+tool);
    const text=source.replace(/#[^\r\n]*/g,'').replace(/\\\r?\n/g,' ');
    if(cargo){
      let section='';
      for(const line of text.split(/\r?\n/)){
        const header=line.trim().match(/^\[+([^\]]+)\]+$/);
        if(header){section=header[1];continue;}
        const kv=line.match(/^\s*([\w-]+)\s*=\s*(.+)/);
        if(!kv)continue;
        const [,key,v]=kv;
        if((section==='package'||section==='bin')&&key==='name'){
          const name=v.match(/["']([^"']+)["']/)?.[1];
          if(name&&(section==='bin'||files.has(relative(folder+'/src/main.rs')!)))targets.push(name);
        }
        if(/dependencies$/.test(section)){
          libraries.push(key);edges.push([path,key]);
          const dep=v.match(/\bpath\s*=\s*["']([^"']+)["']/)?.[1];
          if(dep){check(dep+'/Cargo.toml');edges.push([key,dep+'/Cargo.toml']);}
        }
        if(section==='bin'&&key==='path')check(v.replace(/["']/g,'').trim());
      }
    }else if(cmake){
      for(const dep of text.matchAll(/\bfind_package\s*\(\s*([\w.+-]+)/gi)){
        libraries.push(dep[1]);edges.push([rootNode,dep[1]]);
        issues.push('Verify during configure · '+dep[1]);
      }
      for(const m of text.matchAll(/\b(add_executable|add_library|target_link_libraries|target_include_directories|include_directories|add_dependencies|add_subdirectory)\s*\(([^)]*)\)/gi)){
        const kind=m[1].toLowerCase(),args=words(m[2]).filter(a=>! /^(PUBLIC|PRIVATE|INTERFACE|BEFORE|AFTER|SYSTEM|STATIC|SHARED|MODULE|OBJECT|WIN32|EXCLUDE_FROM_ALL)$/.test(a));
        if(!args.length)continue;
        const [target,...rest]=args;
        if(kind==='add_subdirectory'){check(target+'/CMakeLists.txt');edges.push([path,target]);continue;}
        if(kind.includes('include_directories')){includes.push(...(kind==='include_directories'?args:rest));continue;}
        if(kind==='add_library'||kind==='add_executable'){
          targets.push(target);for(const f of rest)if(/\.\w+$/.test(f))check(f);
        }
        if(kind==='target_link_libraries')libraries.push(...rest);
        for(const dep of rest)edges.push([target,dep]);
      }
    }else{
      for(const m of text.matchAll(/^([\w./-]+)\s*:(?!=)([^\r\n]*)/gm)){
        if(m[1].startsWith('.'))continue;
        targets.push(m[1]);for(const dep of words(m[2]))edges.push([m[1],dep]);
      }
      for(const [,flag,name] of text.matchAll(/(?:^|[\s=])-(I|l)\s*([^\s]+)/g))(flag==='I'?includes:libraries).push(name);
      const defined=new Set(targets);
      for(const [,dep] of edges)if(!defined.has(dep)&&/\.(c|cpp|cc|hpp|h|rs)$/.test(dep))check(dep);
    }
    for(const t of targets)edges.push([rootNode,t]);
    const linked=new Set(edges.map(e=>e[1]));
    for(const lib of libraries){
      if(/\.(a|so|dylib|lib)$/i.test(lib))check(lib);
      if(!linked.has(lib))edges.push([rootNode,lib]);
    }
    for(const inc of includes)edges.push([rootNode,inc]);
    for(const inc of includes)check(inc.replace(/^\$\{CMAKE_CURRENT_SOURCE_DIR\}\/?/,'' )||'.',true);
    return {path,tool,folder,targets:unique(targets.filter(t=>/^[\w][\w./+-]*$/.test(t))),includes:unique(includes),libraries:unique(libraries),edges,issues:unique(issues)};
  });
}
export function buildArgs(tool:string,config:string,target:string,configure=false){
  if(tool==='cmake'){
    const build='build/graft-'+config.toLowerCase();
    return configure?['-S','.','-B',build,'-DCMAKE_BUILD_TYPE='+config]:
      ['--build',build,'--config',config,...(target?['--target',target]:[])];
  }
  if(tool==='cargo')return ['build',...(config==='Release'?['--release']:[]),...(target?['--bin',target]:[])];
  return [...(target?[target]:[]),'CONFIG='+config];
}
