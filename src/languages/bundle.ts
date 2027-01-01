import app from '../../package.json';
import {BUILTIN} from './builtin';
import {blockRegistry,type LanguageBlockModule} from './contracts';
import {validatePack} from './pack';
import {readPackFile} from './packLimits';
import {syntaxOf,hasGrammar} from './syntax';
import {parseCode} from './dynamic';
import {generate} from './generator';
import {walkStmts} from '../types/ast';
import type {LanguageConfigJSON} from '../types';

export const appVersion=app.version;
export type Bundle={
  sdk:1;id:string;publisher:string;release:string;minimum:string;maximum:string;
  permissions:string[];base:string;manifest:LanguageBlockModule;pack:LanguageConfigJSON;
  docs:string;fixtures:{source:string;expected:string[]}[];sha256:string;
};
export function versionOrder(a:string,b:string){
  if(![a,b].every(v=>typeof v==='string'&&/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(v)))throw Error('Use numeric major.minor.patch versions.');
  const left=a.split('.').map(Number),right=b.split('.').map(Number);
  return left[0]-right[0]||left[1]-right[1]||left[2]-right[2];
}
export const supports=(b:Bundle,version:string)=>versionOrder(version,b.minimum)>=0&&versionOrder(version,b.maximum)<=0;
export async function seal(bundle:Bundle){
  const payload={...bundle,sha256:''};
  const bytes=new TextEncoder().encode(JSON.stringify(payload));
  const hash=await crypto.subtle.digest('SHA-256',bytes);
  return {...payload,sha256:Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('')};
}
export async function starter(){
  const python=BUILTIN.find(l=>l.id==='python')!;
  const pack={...python,id:'study_py',name:'Study Python',version:'1.0.0',fileExtension:'studypy',extensions:[],project:undefined};
  return seal({sdk:1,id:pack.id,publisher:'Local author',release:pack.version,minimum:appVersion,maximum:appVersion,
    permissions:['declarative'],base:'python',manifest:blockRegistry.get('python')!,pack,
    docs:'A Python teaching dialect. Open a .studypy file or create a print block. Uses the bundled Python grammar.',
    fixtures:[{source:'print(42)',expected:['print']}],sha256:''});
}
export async function verifyBundle(text:string){
  const b=readPackFile(text).value as Bundle;
  if(!b||b.sdk!==1||typeof b.sha256!=='string'||(await seal(b)).sha256!==b.sha256)throw Error('Invalid SDK version or SHA-256 integrity mismatch.');
  if(typeof b.publisher!=='string'||!b.publisher.trim()||typeof b.docs!=='string'||!b.docs.trim()||
     typeof b.id!=='string'||!/^[a-z][a-z0-9_]{1,62}$/.test(b.id)||b.id!==b.pack?.id||b.release!==b.pack.version||
     BUILTIN.some(p=>p.id===b.id))throw Error('Provide a unique extension ID, publisher, release and documentation.');
  versionOrder(b.release,b.release);
  if(!supports(b,appVersion))throw Error('Requires Graft '+b.minimum+' through '+b.maximum+'. Installed '+appVersion);
  if(JSON.stringify(b.permissions)!=='["declarative"]'||b.pack.project||
    ['scripts','executable','wasm','native','commands','hooks'].some(k=>Object.hasOwnProperty.call(b,k)||Object.hasOwnProperty.call(b.pack,k)))
    throw Error('Executable extensions and project scaffolds are unsupported.');
  const base=BUILTIN.find(p=>p.id===b.base);
  if(!base||JSON.stringify(b.manifest)!==JSON.stringify(blockRegistry.get(base.id)))throw Error('The declared contract must match a bundled grammar manifest.');
  const validated=validatePack(structuredClone(b.pack));
  if(!validated.pack)throw Error(validated.errors.join('\n'));
  const pack=validated.pack;
  delete pack.contractBase;
  if(syntaxOf(pack)?.grammar!==b.manifest.grammar||!hasGrammar(pack))throw Error('The required grammar is unavailable.');
  if(!Array.isArray(b.fixtures)||!b.fixtures.length||b.fixtures.length>24)throw Error('Supply 1–24 fixtures.');
  // Check structural roles against the bundled contract without registering
  // unapproved IDs in the application registry.
  for(const f of b.fixtures){
    if(typeof f.source!=='string'||f.source.length>32768||!Array.isArray(f.expected)||!f.expected.length)
      throw Error('Invalid fixture.');
    const check=(source:string)=>{
      const structural=parseCode(source,base,undefined,undefined,{strict_manifest:true});
      if(structural.report.missing_required.length)throw Error(structural.report.diagnostics.join(' / '));
      const parsed=parseCode(source,pack);
      if(parsed.error||!parsed.prog)throw Error(parsed.error?.msg??'Fixture did not parse.');
      const actual:string[]=[];
      walkStmts(parsed.prog,s=>actual.push(s.kind==='custom'?s.block:s.kind));
      if(JSON.stringify(actual)!==JSON.stringify(f.expected))throw Error('Fixture expected '+f.expected.join(', ')+' but got '+actual.join(', '));
      return parsed.prog;
    }
    const generated=generate(check(f.source),pack,{hasMain:true});
    check(generated.lines.map(l=>l.text).join('\n'));
  }
  return {bundle:b,pack,warnings:validated.warnings};
}
