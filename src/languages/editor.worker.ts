import type {LanguageConfigJSON} from '../types';
import {loadSyntax} from './syntaxAssets';
import {SyntaxSession,syntaxOf} from './syntax';
import {editorAnalysis} from './editorAnalysis';
import {sourceIR} from './sourceIR';
import {setCustomIndex} from './customInfo';

const session=new SyntaxSession();
export type Edit={ticket:number;source:string;lang:LanguageConfigJSON;path:string;strict_manifest:boolean};
let latest=0;
let previous:ReturnType<typeof sourceIR>['identity']=[];
self.onmessage=async({data}:MessageEvent<Edit>)=>{
  const {ticket,source,lang,path,strict_manifest}=data;
  latest=ticket;
  try{
    const grammar=syntaxOf(lang)?.grammar;
    if(grammar)await loadSyntax(undefined,new Set([grammar]));
    if(ticket!==latest)return;
    setCustomIndex([lang]);
    const doc=sourceIR(source,lang,{path,strict_manifest},session,previous);
    if(doc.parsed.prog&&!doc.parsed.error)previous=doc.identity;
    self.postMessage({ticket,...editorAnalysis(doc)});
  }catch(error){self.postMessage({ticket,error:String(error)});}
};
