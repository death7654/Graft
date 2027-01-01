import type {LanguageConfigJSON,Stmt} from '../types';
import {blockRegistry,roleName} from './contracts';
import {parseCode} from './dynamic';
import {generate} from './generator';
import {translationIssues} from './translation';
import {runProgram} from '../engine/interpreter';
import {simLookup} from './customInfo';
import {certifyPack} from './certification';

type Pack=LanguageConfigJSON;
// Only run small author-controlled arithmetic and control-flow examples.
// Structural fixtures may contain arbitrary native constructs.
function coreProgram(total:number):Stmt[]{
  return [
    {id:'set',kind:'set',name:'total',value:{k:'num',v:total}},
    {id:'loop',kind:'repeat',times:{k:'num',v:2},body:[
      {id:'increment',kind:'change',name:'total',value:{k:'num',v:1}}
    ]},
    {id:'print',kind:'print',value:{k:'var',n:'total'}}
  ];
}
function execute(program:Stmt[],pack:Pack){
  const trace=runProgram(program,100,simLookup,[],false,undefined,undefined,pack.collections,undefined,pack.id);
  if(trace.some(step=>/Skipped |not simulated|Native Run/.test(step.label)))throw Error('Simulation skipped an instruction');
  return trace[trace.length-1]?.output.join('\n');
}
function render(program:Stmt[],pack:Pack){
  const generated=generate(program,pack,{hasMain:true});
  if(generated.warnings.length)throw Error(generated.warnings.join(' '));
  return generated.lines.map(line=>line.text).join('\n');
}
function roundTrip(program:Stmt[],pack:Pack){
  const parsed=parseCode(render(program,pack),pack);
  if(!parsed.prog||parsed.error)throw Error(parsed.error?.msg??'No structured program');
  return parsed.prog;
}
function editCore(pack:Pack){
  const parsed=roundTrip(coreProgram(40),pack);
  const first=parsed.find(s=>s.kind==='set'&&s.name==='total');
  if(first?.kind!=='set'||first.value.k!=='num'||first.value.v!==40)
    throw Error('The assignment is not editable as a number');
  first.value.v=41;
  const replay=roundTrip(parsed,pack);
  if(execute(replay,pack)!=='43')throw Error('Edited output differs from 43');
  return replay;
}
function translated(program:Stmt[],source:Pack,target:Pack){
  try{
    const issues=translationIssues(program,source,target);
    if(issues.length)return {target:target.id,status:'review',issues:issues.map(i=>i.message)};
    const output=execute(roundTrip(program,target),target);
    return {target:target.id,status:output==='43'?'matched':'mismatch',output};
  }catch(error){return {target:target.id,status:'unavailable',reason:String(error)};}
}

export async function coverageReport(pack:Pack,targets:Pack[],rich:string,structural:string){
  const report=await certifyPack(pack,rich,structural);
  const manifest=blockRegistry.get(pack.id);
  if(!manifest)throw Error('No manifest for '+pack.id);
  const seen=new Set(report.fixtures.flatMap(f=>[...f.lowered,...f.customValues]));
  const blocks=(pack.customBlocks??[]).map(d=>{
    const info=simLookup(pack.id+'.'+d.id);
    return {
      id:d.id,shape:d.shape,observed:seen.has(pack.id+'.'+d.id),
      template:!!d.code.open,simulator:info?.nativeOnly?'native-only':info?.sim?'declared':'unclassified',
      nativeExecution:'unverified',translation:'unverified'
    };
  });
  let edited:Stmt[]|undefined,editError:string|undefined;
  try{edited=editCore(pack);}catch(error){editError=String(error);}
  const translations=targets.filter(target=>target.id!==pack.id).map(target=>edited?
    translated(edited,pack,target):{target:target.id,status:'not attempted'});
  return {
    language:pack.id,grammar:manifest.grammar,backend:report.backend,tier:manifest.tier,
    scope:'Built-in fixtures only. Native programs were not launched.',
    parsing:{bindings:report.bindings,observedKinds:report.observedNodeKinds,
      roles:report.roles,features:report.annotations,fixtures:report.fixtures,
      required:manifest.required_blocks.map(s=>roleName(s.role))},
    structuredEdit:{passed:!!edited,error:editError},
    generationAndSimulation:report.roundTrips,
    nativeExecution:'unverified',translations,blocks,
    gaps:{unobserved:blocks.filter(b=>!b.observed).map(b=>b.id),
      unclassified:blocks.filter(b=>b.simulator==='unclassified').map(b=>b.id),
      needsTranslationReview:translations.filter(t=>t.status!=='matched').map(t=>t.target)},
    certification:{passed:report.passed,issues:report.issues}
  };
}

type Report=Awaited<ReturnType<typeof coverageReport>>;
export function coverageMatrix(reports:Report[]){
  const count=<T,>(rows:T[],ok:(row:T)=>boolean)=>rows.filter(ok).length+'/'+rows.length;
  const rows=[
    '# Graft language coverage','',
    'Counts are successful fixtures or target languages over attempts. Generation measures stable regenerated source. Native execution requires a separate run.','',
    '| Pack | Parse | Structured edit | Generation | Simulation | Native | Translation |',
    '| --- | --- | --- | --- | --- | --- | --- |'
  ];
  for(const report of reports){
    const runs=report.generationAndSimulation;
    rows.push('| '+[report.language,count(report.parsing.fixtures,f=>!f.readerError),
      report.structuredEdit.passed?'pass':'review',count(runs,r=>r.stableSource===true),
      count(runs,r=>!r.error),report.nativeExecution,count(report.translations,t=>t.status==='matched')].join(' | ')+' |');
  }
  rows.push('','## Follow-up by pack','');
  for(const report of reports){
    const gaps=[...report.certification.issues,report.structuredEdit.error,
      ...report.translations.filter(t=>t.status!=='matched').map(t=>'translation to '+t.target+' ('+t.status+')')].filter(Boolean);
    rows.push('- **'+report.language+'** '+(gaps.join(' · ')||'No fixture failures recorded')+
      '. '+report.gaps.unobserved.length+' custom blocks outside fixture coverage.');
  }
  return rows.join('\n')+'\n';
}
