export const SCHEMA_VERSION=2;
export type BlockRole='ModuleScope'|'CallableUnit'|'TypeDefinition'|'Entrypoint'|'UserDefinedFunction'|'UnclassifiedRegion'|{CustomBlock:string};
export type ExecutionSupport='ParseOnly'|'Interpreted'|'WasmSandbox'|'CompileTimeRustModule';
export type Tier='FullTreeSitter'|'PartialQueries'|'FallbackLexical';
export interface RequiredBlockSpec {operator?:string;role:BlockRole;node_kinds:string[];min_count:number}
export interface FeatureSpec {id:string;node_kinds:string[];min_count:number}
export interface FeatureSite {id:string;node_kind:string;span:{start:Position;end:Position};detail?:string}
export interface LanguageBlockModule {
  feature_specs:FeatureSpec[];
  schema_version:number; language_id:string; grammar:string; tier:Tier; execution_support:ExecutionSupport;
  udf_isolation:'Disconnected'; required_blocks:RequiredBlockSpec[]; custom_block_specs:RequiredBlockSpec[];
  entry_name:string; call_kinds:string[]; stdlib:string[];
}
export interface Position { byte:number;line:number;column:number }
export interface StructuralBlock {
  features:FeatureSite[];
  symbol_id:string; name:string; role:BlockRole; node_kind:string; span:{start:Position;end:Position};
  thread_id:string; thread_kind:'MainThread'|'UdfThread'; parent_id?:string;
}
export interface BlockPresenceReport {
  schema_version:number; language_id:string; normalized_path:string; tier:Tier;
  present_counts:Record<string,number>;missing_required:string[];custom_blocks_found:string[];diagnostics:string[];
  main_blocks:StructuralBlock[];
  udf_block_threads:{thread_id:string;thread_kind:'UdfThread';blocks:StructuralBlock[]}[];
  imports:{local:string;source:string;remote:string}[]; exports:string[]; calls:string[]; local_calls?:string[]; star_exports?:string[];
}
export const roleName=(r:BlockRole)=>typeof r==='string'?r:r.CustomBlock;
const reserved=new Set(['ModuleScope','CallableUnit','Entrypoint','TypeDefinition','UnclassifiedRegion','UserDefinedFunction']);
// Only structural uses of broad grammar categories may mint custom blocks.
const structuralExceptions:Record<string,string[]>={
  c:['generic_expression'],python:['with_statement','match_statement','type_alias_statement'],
  javascript:['import_statement'],java:['try_with_resources_statement','synchronized_statement'],
  csharp:['using_statement','lock_statement','query_expression']
};
export class LanguageRegistry {
  private modules=new Map<string,LanguageBlockModule>();
  register(m:LanguageBlockModule) {
    const fail=(why:string):never=>{throw Error(m.language_id+': '+why);};
    if(!/^[a-z][\w-]*$/.test(m.language_id)||this.modules.has(m.language_id))fail('invalid or duplicate language');
    if(m.schema_version!==SCHEMA_VERSION||m.udf_isolation!=='Disconnected'||!m.grammar||
      !['FullTreeSitter','PartialQueries','FallbackLexical'].includes(m.tier)||
      !['ParseOnly','Interpreted','WasmSandbox','CompileTimeRustModule'].includes(m.execution_support))fail('unsupported manifest');
    const ids=new Set<string>(),nodes=new Set<string>();
    for(const spec of [...m.required_blocks,...m.custom_block_specs]){
      const id=roleName(spec.role);
      if(!/^[a-zA-Z_]\w*$/.test(id)||ids.has(id)||!Number.isSafeInteger(spec.min_count)||spec.min_count<0||
        !spec.node_kinds.length||new Set(spec.node_kinds).size!==spec.node_kinds.length)fail('invalid block '+id);
      ids.add(id);
      const custom=m.custom_block_specs.includes(spec);
      if(custom!== (typeof spec.role==='object')||custom===reserved.has(id))fail('invalid role '+id);
      if(custom&&spec.node_kinds.some(k=>k==='binary_operator'||k==='unary_operator')&&
        (m.language_id!=='r'||id!=='formula'||spec.operator!=='~'))fail('generic operator');
      if(custom&&/(?:call|loop|enumerate|iterator|stdlib|^for$|^while$)/i.test(id))fail('ordinary syntax '+id);
      for(const node of spec.node_kinds){
        if(!/^[a-zA-Z_]\w*$/.test(node)||m.call_kinds.includes(node)||
          /(?:call_expression|CallExpression|invocation_expression|function_call|for_statement|while_statement|for_in_statement|^call$)/.test(node))fail('ordinary syntax '+node);
        if(custom&&!structuralExceptions[m.language_id]?.includes(node)&&/(?:^|_)(?:for|loop|foreach|while|iterator|invocation|argument|statement|expression|call|identifier|switch)(?:_|$)|^(?:For|While|Call|Expression|Identifier|VariableStatement)/.test(node)&&
          !['binary_operator','unary_operator'].includes(node))fail('non-structural custom node '+node);
        if(nodes.has(node)&&id!=='Entrypoint')fail('overlapping node '+node);
        nodes.add(node);
      }
    }
    if(!m.required_blocks.some(s=>s.role==='ModuleScope'&&s.min_count===1)||!ids.has('CallableUnit'))fail('missing core contract');
    if(!Array.isArray(m.feature_specs)||!m.feature_specs.length)fail('missing feature specs');
    for(const spec of m.feature_specs){
      if(!/^[a-z][a-z_0-9]*$/.test(spec.id)||ids.has(spec.id)||reserved.has(spec.id)||
        /^(?:enumerate|for|while|call|iterator|loop)$/.test(spec.id)||
        !Number.isSafeInteger(spec.min_count)||spec.min_count<0||!spec.node_kinds.length||
        new Set(spec.node_kinds).size!==spec.node_kinds.length||
        spec.node_kinds.some(k=>!/^[a-zA-Z_]\w*$/.test(k)||/^(?:for|while|loop|for_in)_statement$/.test(k)))
        fail('invalid feature '+spec.id);
      ids.add(spec.id);
    }
    this.modules.set(m.language_id,m);
  }
  private aliases=new Set<string>();
  bindDialect(id:string,base:string){
    const source=this.modules.get(base);
    if(!source||this.aliases.has(base)||this.modules.has(id)&&!this.aliases.has(id))throw Error('Invalid grammar alias');
    this.modules.set(id,{...source,language_id:id,execution_support:'Interpreted'});
    this.aliases.add(id);
  }
  unbindDialect(id:string){
    if(this.aliases.delete(id))this.modules.delete(id);
  }
  get(id:string){return this.modules.get(id);}
  all(){return [...this.modules.values()];}
}
export function byKind(m:LanguageBlockModule){
  const result=new Map<string,string[]>();
  for(const spec of m.feature_specs)for(const kind of spec.node_kinds){
    const group=result.get(kind)??[];
    group.push(spec.id);result.set(kind,group);
  }
  return result;
}
export const blockRegistry=new LanguageRegistry();
const manifests=import.meta.glob('./modules/*/manifest.json',{eager:true,import:'default'}) as Record<string,LanguageBlockModule>;
for(const [path,module] of Object.entries(manifests)){
  if(path.split('/')[2]!==module.language_id)throw Error('Manifest path mismatch '+path);
  blockRegistry.register(module);
}
