import type { LanguageConfigJSON } from '../types';

export interface Library { name: string; version?: string; alias?: string; raw?: boolean }

// Keep explicit source imports intact when importing existing projects.
export function library(spec: string): Library | undefined {
  const text = spec.trim();
  if (/^(?:#include |from |import |const |local |require[ (]|library\(|use )/.test(text)) {
    const name = /^import\b.*?(?:\bfrom\s*)?["']([^"']+)["']/.exec(text)?.[1] ??
      /^(?:from|import|use)\s+([\w-]+)/.exec(text)?.[1] ??
      /(?:require|library)\s*\(?\s*["']?([@\w./:-]+)/.exec(text)?.[1];
    return { name: name ?? '', raw: true };
  }
  const match = /^((?:@[\w.-]+\/)?[A-Za-z_][\w./-]*)(?:@([=~^]?\d+(?:\.\d+){0,2}(?:-[\w.-]+)?))?(?:\s+as\s+([A-Za-z_]\w*))?$/.exec(text);
  if (!match || match[1].includes('..')||match[1].endsWith('/')||match[1].includes('//')) return;
  return { name: match[1], version: match[2], alias: match[3] };
}

// Offline selection among discovered versions. Never infer an installed
// version from a manifest constraint or silently select a prerelease.
function release(text:string){
  if(!/^\d+(?:\.\d+){0,2}$/.test(text))return;
  const parts=text.split('.').map(Number);
  if(!parts.every(Number.isSafeInteger))return;
  return parts;
}
function compare(a:number[],b:number[]){
  for(let i=0;i<3;i++){
    const diff=(a[i]??0)-(b[i]??0);
    if(diff)return diff;
  }
  return 0;
}
export function satisfiesVersion(version:string,request?:string){
  if(request?.startsWith('='))return version===request.slice(1);
  if(version===request)return true;
  const candidate=release(version);
  if(candidate?.length!==3)return false;
  if(!request)return true;
  const prefix=request[0];
  const base=release(request.replace(/^[~^]/,''));
  if(!base||compare(candidate,base)<0)return false;
  let fixed=base.length;
  if(prefix==='~')fixed=Math.min(2,base.length);
  if(prefix==='^'){
    const nonzero=base.findIndex(n=>n!==0);
    fixed=nonzero<0?base.length:nonzero+1;
  }
  return base.slice(0,fixed).every((n,i)=>n===candidate[i]);
}

export function selectedLibrary(spec:string,catalog:readonly string[],language?:string){
  const requested=library(spec);
  if(!requested||requested.raw||requested.version?.startsWith('=')||
    (language==='python'&&requested.version))return spec;
  let best:string|undefined;
  for(const entry of catalog){
    const item=library(entry);
    if(item?.name!==requested.name||!item.version)continue;
    if(requested.version===item.version){best=item.version;break;}
    if(release(item.version)?.length!==3||
      !satisfiesVersion(item.version,requested.version))continue;
    if(!best||compare(release(item.version)!,release(best)!)>0)best=item.version;
  }
  return best?requested.name+'@'+(language==='rust'?'=':'')+best+(requested.alias?' as '+requested.alias:''):spec;
}

export function importLine(spec: string, lang: LanguageConfigJSON) {
  const item = library(spec);
  if (!item || item.raw) return spec.trim();
  const { name, alias } = item;
  const binding = alias ?? name.split('/').pop()!.replace(/\W/g, '_');
  if(lang.id==='rust')return 'use '+name.replace(/-/g,'_')+(alias?' as '+alias:'')+';';
  const template = lang.modules?.library ?? '{lib}';
  return template.replace(/\{binding\}/g, binding).replace(/\{alias\}/g, alias ? ' as ' + alias : '').replace(/\{lib\}/g, name);
}

export function dependencies(specs: Iterable<string>, lang: LanguageConfigJSON, warnings: Set<string>) {
  const project = lang.project;
  if (!project?.dependency) return '';
  const versions = new Map<string, Set<string>>();
  for (const spec of specs) {
    const item = library(spec);
    if (!item?.name) continue;
    const node=lang.id==='javascript'||lang.id==='typescript';
    if(node&&/^(?:\.|\/|node:)/.test(item.name))continue;
    const name = project.packageRoot === 'dot' ? item.name.split('.')[0] :
      node?item.name.split('/').slice(0,item.name.startsWith('@')?2:1).join('/'):item.name;
    if (project.std?.includes(name) || !/^(?:@[\w.-]+\/)?[\w.-]+$/.test(name)) continue;
    if(!versions.has(name))versions.set(name,new Set());
    if(item.version)versions.get(name)!.add(item.version);
  }
  return [...versions].map(([name, requests]) => {
    const constraints=[...requests];
    let version=constraints[0];
    if(constraints.length>1){
      const match=constraints.find(v=>constraints.every(r=>satisfiesVersion(v.replace(/^=/,''),r)));
      if(match)version=match;
      else warnings.add('Conflicting versions of '+name+' ('+constraints.join(', ')+'). Using '+version);
    }
    if(lang.id==='python'&&version&&/^[~^]/.test(version)){
      warnings.add('Python requires an exact version for '+name+'. Exporting without a pin.');
      version='';
    }
    if(lang.id!=='rust'&&version?.startsWith('='))version=version.slice(1);
    const template = version && project.pinned ? project.pinned : project.dependency;
    if (version && !project.pinned) warnings.add(lang.name + ' does not specify a version template for ' + name);
    return template.replace(/\{lib\}/g, name).replace(/\{version\}/g, version ?? '*');
  }).join(project.separator ?? '\n');
}
