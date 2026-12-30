import type {SourceReview} from '../languages/patch';
import {canonical} from '../types/equivalence';
import type {SourceFile} from '../languages/project';
import type {ForeignFile} from '../languages/importProject';
import {sourceTree} from '../languages/sourceTree';
import {sourceBytes} from './sourceBytes';
import {projectZip} from './archive';

// A generated translation must never replace a source under its old extension.
// Replay only against the original selected for this preview.
export function reviewArchive(files:SourceFile[],other:ForeignFile[],active:number,plan:SourceReview){
  const original=files[active]?.original;
  if(plan.generated||!original||plan.path!==original.path||plan.encoding!==original.encoding)
    throw Error('Review the original source before exporting.');
  if(canonical(files[active].program)!==plan.reviewedProgram)
    throw Error('The blocks changed. Review the edits again.');
  const parts:string[]=[];
  let cursor=0;
  for(const patch of plan.patches){
    const {start,end}=patch;
    if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<cursor||end<start||
       end>original.text.length||original.text.slice(start,end)!==patch.original)
      throw Error('The source changed. Review the edits again.');
    parts.push(original.text.slice(cursor,start),patch.replacement);
    cursor=end;
  }
  parts.push(original.text.slice(cursor));
  if(parts.join('')!==plan.text)throw Error('The reviewed edits no longer match the source.');
  const copy=files.slice();
  copy[active]={...files[active],original:{...original,text:plan.text}};
  return projectZip(sourceTree(copy,other).map(f=>[f.path,sourceBytes(f.text,f.encoding)]));
}
