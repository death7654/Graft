import {blockRegistry,type BlockPresenceReport} from './contracts';
import {normalizePath} from './presence';

export interface Reference {
  path:string;name:string;resolution:'local'|'stdlib'|'imported'|'external'|'missing'|'unknown';
}
// File-level facts only. These records never create execution or containment edges.
export function resolveReferences(reports:BlockPresenceReport[]):Reference[]{
  const modules=new Map<string,Set<string>>();
  const exact=new Map<string,Set<string>>();
  const owners=new Map<Set<string>,BlockPresenceReport>();
  for(const r of reports){
    const exports=new Set(r.exports);
    const key=r.language_id+'::'+r.normalized_path;
    modules.set(key.replace(/\.[^/.]+$/,''),exports);
    exact.set(key,exports);
    owners.set(exports,r);
  }
  function scriptTarget(path:string,language:string){
    const alternate=language==='typescript'?'javascript':'typescript';
    const direct=exact.get(language+'::'+path)??exact.get(alternate+'::'+path);
    if(direct)return direct;
    const stem=path.replace(/\.[cm]?[jt]sx?$/,'');
    for(const candidate of [stem,stem+'/index']){
      const match=modules.get(language+'::'+candidate)??modules.get(alternate+'::'+candidate);
      if(match)return match;
    }
  }
  // Traverse only requested exports. Direct names mask stars, a diamond
  // reaching one declaring file is unambiguous, and cycles terminate.
  const cache=new Map<Set<string>,Map<string,Reference['resolution']>>();
  function exportedBy(target:Set<string>,name:string|undefined):Reference['resolution']{
    if(!name)return 'unknown';
    if(target.has(name))return 'imported';
    if(name==='default')return 'missing';
    const prior=cache.get(target)?.get(name);
    if(prior)return prior;
    const pending=[target],seen=new Set<Set<string>>();
    let declarations=0,uncertain=false;
    while(pending.length){
      const current=pending.pop()!;
      if(seen.has(current))continue;
      seen.add(current);
      if(current.has(name)){declarations++;continue;}
      const owner=owners.get(current)!;
      const dir=owner.normalized_path.slice(0,owner.normalized_path.lastIndexOf('/')+1);
      for(const spec of owner.star_exports??[]){
        const next=spec.startsWith('.')?scriptTarget(normalizePath(dir+spec),owner.language_id):undefined;
        if(next)pending.push(next);
        else uncertain=true;
      }
    }
    const answer=uncertain||declarations>1?'unknown':declarations?'imported':'missing';
    if(!cache.has(target))cache.set(target,new Map());
    cache.get(target)!.set(name,answer);
    return answer;
  }
  const result:Reference[]=[];
  for(const r of reports){
    const path=r.normalized_path,dir=path.slice(0,path.lastIndexOf('/')+1);
    const locals=new Set(r.udf_block_threads.map(t=>t.blocks[0].name));
    for(const b of r.main_blocks)if(b.role==='TypeDefinition'||b.role==='Entrypoint')locals.add(b.name);
    const scoped=r.local_calls&&new Set(r.local_calls);
    const imports=new Map<string,BlockPresenceReport['imports'][number]>();
    const conflicts=new Set<string>();
    for(const item of r.imports){
      const prior=imports.get(item.local);
      if(prior&&(prior.source!==item.source||prior.remote!==item.remote))conflicts.add(item.local);
      imports.set(item.local,item);
    }
    const known=new Set(blockRegistry.get(r.language_id)?.stdlib);
    for(const name of r.calls){
      const [base,member]=name.split('.');
      const imp=imports.get(base);
      let resolution:Reference['resolution']='unknown';
      if(scoped?scoped.has(name):locals.has(base))resolution='local';
      else if(conflicts.has(base))resolution='unknown';
      else if(imp){
        const key=r.language_id+'::';
        const src=r.language_id==='python'?imp.source.replace(/^\./,'').replace(/\./g,'/'):imp.source.replace(/\.[cm]?[jt]s$/,'');
        const relative=normalizePath(dir+src);
        const js=r.language_id==='typescript'||r.language_id==='javascript';
        const target=js?(imp.source.startsWith('.')?scriptTarget(normalizePath(dir+imp.source),r.language_id):undefined)
          :modules.get(key+relative)??modules.get(key+src);
        resolution=target?exportedBy(target,imp.remote==='*'?member:imp.remote):imp.source.startsWith('.')?'missing':'external';
      }else if(known.has(name))resolution='stdlib';
      else if((name==='import'||name==='super')&&['javascript','typescript'].includes(r.language_id))continue;
      else if(!name.includes('.')&&['python','javascript','typescript'].includes(r.language_id))resolution='missing';
      result.push({path,name,resolution});
    }
  }
  return result;
}
