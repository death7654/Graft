import type {Node} from 'web-tree-sitter';
import {byKind,blockRegistry,roleName,SCHEMA_VERSION,type StructuralBlock,type BlockPresenceReport,type LanguageBlockModule,type BlockRole,type Position} from './contracts';

export type ParseOptions={path?:string;strict_manifest?:boolean};
import {javascriptImports} from './modules/javascript/imports';
import {featureModule} from './featureRegistry';
export type FeatureMatch={id:string;detail?:string};
export type BindingFacts={star_exports:string[];imports:BlockPresenceReport['imports'];exports:string[];local_calls:string[]};
export type Match={bindings?:BindingFacts;features?:FeatureMatch[];metadataOnly?:boolean;kind:string;start:number;end:number;name?:string;entry?:boolean;exported?:boolean};
export function normalizePath(path:string){
  const out:string[]=[];
  for(const part of path.replace(/\\/g,'/').split('/')){
    if(!part||part==='.')continue;
    if(part==='..'&&out.length&&out[out.length-1]!=='..')out.pop();else out.push(part);
  }
  return out.join('/')||'untitled';
}

// Node offsets use UTF-16. Convert only requested boundaries, in source order.
function coordinates(source:string,matches:Match[]){
  const points=new Map<number,Position>();
  let byte=0,line=1,column=1,i=0;
  const offsets=new Set<number>();
  for(const m of matches){offsets.add(m.start);offsets.add(m.end);}
  for(const end of [...offsets].sort((a,b)=>a-b)){
    while(i<end){
      const cp=source.codePointAt(i)!;
      byte+=cp<128?1:cp<2048?2:cp<65536?3:4;
      i+=cp>65535?2:1;
      if(cp===10){line++;column=1;}else column+=cp>65535?2:1;
    }
    points.set(end,{byte,line,column});
  }
  return points;
}

export function nodeName(n:Node):string|undefined {
  let d=n.childForFieldName('declarator');
  while(d?.childForFieldName('declarator'))d=d.childForFieldName('declarator');
  const direct=n.childForFieldName('name')??d;
  if(direct)return direct.text;
  const parent=n.parent;
  if(parent?.type==='binary_operator'){
    const lhs=parent.childForFieldName('lhs'),rhs=parent.childForFieldName('rhs');
    if(lhs?.type==='identifier'&&/<-|^=$/.test(parent.childForFieldName('operator')?.text??parent.child(1)?.text??''))return lhs.text;
    if(rhs?.type==='identifier'&&/^->/.test(parent.child(1)?.text??''))return rhs.text;
  }
  if(parent?.type==='variable_declarator')return parent.childForFieldName('name')?.text;
  if(parent?.type==='assignment')return parent.childForFieldName('left')?.text;
  if(n.type==='attribute_item'||n.type==='decorator'||n.type==='attribute_list'||n.type==='attribute')
    return n.text.match(/[A-Za-z_]\w*/)?.[0];
  return undefined;
}

function scan(root:Node,m:LanguageBlockModule,types:Set<string>){
  const matches:Match[]=[];
  const rules=featureModule(m.language_id);
  const features=byKind(m);
  const custom=new Map(m.custom_block_specs.flatMap(s=>s.node_kinds.map(k=>[k,s] as const)));
  const stack=[root];
  while(stack.length){
    const node=stack.pop()!;
    const kind=node.type;
    if(types.has(kind)||features.has(kind)){
      const annotations:FeatureMatch[]=[];
      for(const id of features.get(kind)??[]){
        const check=rules?.features[id];
        // A call is never promoted on its own. Only a pack-specific predicate
        // may record a semantic property on its enclosing structural block.
        if(!check&&m.call_kinds.includes(kind))continue;
        const result=check?check(node):true;
        if(result)annotations.push(typeof result==='string'?{id,detail:result.slice(0,160)}:{id});
      }
      const rule=custom.get(kind);
      const predicate=rule&&rules?.blocks?.[roleName(rule.role)];
      const operator=rule?.operator?(node.childForFieldName('operator')??node.child(kind==='binary_operator'?1:0))?.text:undefined;
      const guard=m.entry_name==='__name__'&&kind==='if_statement';
      const validGuard=guard&&node.parent?.id===root.id&&/^__name__\s*==\s*['"]__main__['"]$/.test(node.childForFieldName('condition')?.text??'');
      const emit=types.has(kind)&&(!predicate||predicate(node))&&(!guard||validGuard)&&operator===rule?.operator;
      if(emit||annotations.length){
        const call=m.call_kinds.includes(kind);
        const name=call?(node.childForFieldName('function')??node.childForFieldName('method')??node.childForFieldName('name'))?.text:
          emit?(rules?.name?.(node)??nodeName(node)):undefined;
        const managed=m.language_id==='java'||m.language_id==='csharp';
        const entry=validGuard||!!m.entry_name&&name===m.entry_name&&
          (managed?node.children.some(c=>c&&/\bstatic\b/.test(c.type==='modifiers'||c.type==='modifier'?c.text:'')):node.parent?.id===root.id);
        matches.push({kind,start:node.startIndex,end:node.endIndex,name:validGuard?'__main__':name,entry,
          metadataOnly:!emit,features:annotations,
          exported:node.parent?.type==='export_statement'||node.parent?.parent?.parent?.type==='export_statement'});
      }
    }
    const children=node.namedChildren;
    for(let i=children.length-1;i>=0;i--)if(children[i])stack.push(children[i]!);
  }
  return matches;
}

export function presence(source:string,id:string,options:ParseOptions,root?:Node,compiler?:Match[],error?:string):BlockPresenceReport {
  const m=blockRegistry.get(id),path=normalizePath(options.path??'untitled');
  const report:BlockPresenceReport={schema_version:SCHEMA_VERSION,language_id:id,normalized_path:path,
    tier:m&&(root||compiler)?m.tier:'FallbackLexical',present_counts:{},missing_required:[],custom_blocks_found:[],
    diagnostics:[],main_blocks:[],udf_block_threads:[],calls:[],imports:[],exports:[]};
  const rules=[...m?.required_blocks??[],...m?.custom_block_specs??[]];
  for(const f of m?.feature_specs??[])report.present_counts[f.id]=0;
  const roles=new Map<string,BlockRole>();
  for(const s of rules){
    report.present_counts[roleName(s.role)]=0;
    if(s.role!=='Entrypoint')for(const k of s.node_kinds)roles.set(k,s.role);
  }
  const entryKinds=m?.required_blocks.find(s=>s.role==='Entrypoint')?.node_kinds??[];
  const types=new Set([...roles.keys(),...entryKinds,...m?.call_kinds??[]]);
  let matches=m&&root?scan(root,m,types):compiler??[];
  if(error||!source.trim()||!m||report.tier==='FallbackLexical'||
    (root&&!root.namedChildren.some(n=>n&&!n.isExtra&&!n.type.includes('comment')))){
    report.diagnostics.push(error??(!source.trim()?'Empty source':report.tier==='FallbackLexical'?'FallbackLexical: no structural grammar for '+id:'No executable source'));
    matches=[];
  }
  if(!matches.length){
    report.diagnostics.push('UnclassifiedRegion: no reliable structural matches');
    matches=[{kind:'UnclassifiedRegion',name:'unclassified',start:0,end:source.length}];
  }
  const bindings=matches[0]?.bindings;
  if(bindings){
    report.imports=bindings.imports;
    report.local_calls=bindings.local_calls;
    report.star_exports=bindings.star_exports;
  }
  if(id==='javascript'&&root&&!error)javascriptImports(root,report);
  const points=coordinates(source,matches);
  const prefix=id+'::'+path+'::';
  const seen=new Set<string>(),ids=new Map<string,number>(),calls=new Set<string>(),exports=new Set<string>();
  const active:{end:number;block:StructuralBlock;scope:string;target:StructuralBlock[]}[]=[];
  for(const match of matches){
    const {start,end,kind}=match;
    if(!bindings&&(kind==='import_statement'||kind==='import_from_statement'||kind==='ImportDeclaration')){
      const text=source.slice(start,end);
      const py=id==='python';
      const parts=py?/^(?:from\s+([\w.]+)\s+)?import\s+([^#;]+)/.exec(text):
        /^import\s+(?:type\s+)?(?:\w+,\s*)?(?:\{([^}]+)\}|\*\s+as\s+(\w+))\s*from\s*['"]([^'"]+)['"]/.exec(text);
      if(parts){
        const names=py?parts[2]:parts[1]??'* as '+parts[2];
        for(const part of names.replace(/[()]/g,'').split(',')){
          const [remote,alias]=part.trim().split(/\s+as\s+/);
          if(!remote)continue;
          if(py&&!parts[1])report.imports.push({source:remote,remote:'*',local:alias??remote});
          else report.imports.push({source:py?parts[1]:parts[3],remote,local:alias??remote});
        }
      }
    }
    const call=m?.call_kinds.includes(kind);
    if(call&&match.name&&/^[\w.]+$/.test(match.name))calls.add(match.name);
    while(active.length&&active[active.length-1].end<end)active.pop();
    const parent=active[active.length-1];
    const span={start:points.get(start)!,end:points.get(end)!};
    const features=[];
    for(const f of match.features??[]){
      const key=start+':'+end+':'+f.id;
      if(seen.has(key))continue;
      seen.add(key);
      features.push({...f,node_kind:kind,span});
      report.present_counts[f.id]=(report.present_counts[f.id]??0)+1;
      if(f.id==='move_risk'&&report.diagnostics.length<25)report.diagnostics.push('Line '+span.start.line+': '+f.detail);
    }
    let role:BlockRole|undefined=kind==='UnclassifiedRegion'?'UnclassifiedRegion':roles.get(kind);
    if(match.entry&&entryKinds.includes(kind))role='Entrypoint';
    if(!role||match.metadataOnly||call){
      parent?.block.features.push(...features);
      continue;
    }
    const key=start+':'+end+':'+roleName(role);
    if(seen.has(key))continue;
    seen.add(key);
    const udf=role==='CallableUnit';
    if(udf)role='UserDefinedFunction';
    const name=match.name??(role==='ModuleScope'?path:kind);
    const scope=parent?.scope??'$';
    const base=scope+'::'+name+'::'+kind;
    const n=(ids.get(base)??0)+1;
    ids.set(base,n);
    const symbol_id=prefix+base+(n>1?'#'+n:'');
    const thread_id=udf?symbol_id:parent?.block.thread_id??prefix+'main';
    const thread_kind=udf?'UdfThread':parent?.block.thread_kind??'MainThread';
    const target:StructuralBlock[]=udf?[]:parent?.target??report.main_blocks;
    if(udf)report.udf_block_threads.push({thread_id,thread_kind:'UdfThread',blocks:target});
    const block:StructuralBlock={symbol_id,name,role,node_kind:kind,thread_id,thread_kind,
      span,features};
    if(!udf&&parent&&parent.block.thread_id===thread_id)block.parent_id=parent.block.symbol_id;
    target.push(block);
    const label=roleName(role);
    report.present_counts[label]=(report.present_counts[label]??0)+1;
    if(udf||role==='Entrypoint'&&roles.get(kind)==='CallableUnit')report.present_counts.CallableUnit++;
    if(typeof role==='object'&&report.present_counts[label]===1)report.custom_blocks_found.push(label);
    if((udf||role==='TypeDefinition')&&parent?.block.role==='ModuleScope'&&
      (!['typescript','javascript'].includes(id)||match.exported))exports.add(name);
    active.push({end,block,scope:role==='ModuleScope'?'$':scope+'.'+name+(n>1?'#'+n:''),target});
  }
  report.calls=[...calls];report.exports=bindings?.exports??[...exports];
  for(const rule of rules){
    const label=roleName(rule.role);
    if(report.present_counts[label]<rule.min_count)report.missing_required.push(label);
  }
  for(const f of m?.feature_specs??[]){
    if(report.present_counts[f.id]<f.min_count)report.missing_required.push(f.id);
  }
  if(!m)report.missing_required.push('ModuleScope');
  if(options.strict_manifest&&report.missing_required.length)
    report.diagnostics.push('strict_manifest: missing '+report.missing_required.join(', '));
  return report;
}
