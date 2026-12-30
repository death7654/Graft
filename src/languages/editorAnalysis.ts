import type {sourceIR} from './sourceIR';
import {semanticNotes} from './semanticNotes';

// Keep native syntax and incomplete expression coverage distinct from parse
// failures. Transfer offsets and messages only, never the syntax tree.
export function editorAnalysis(doc:ReturnType<typeof sourceIR>){
  const notes:{message:string;start?:number;end?:number}[]=[];
  let total=0;
  for(const issue of doc.issues){
    if(issue.severity!=='Unsupported'&&issue.severity!=='Info')continue;
    total++;
    if(notes.length<80)notes.push({message:issue.message.slice(0,320),
      start:issue.span?.start,end:issue.span?.end});
  }
  return {result:doc.parsed,ordinals:doc.serialize().ordinals,learning:semanticNotes(doc.facts),
    mapping:{total,notes}};
}
export type EditorAnalysis=ReturnType<typeof editorAnalysis>;
