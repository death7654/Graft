import type {Suggestion} from './complete';

// Textarea offsets and default LSP positions both count UTF-16 code units.
export function position(text:string,caret:number){
  const before=text.slice(0,caret);
  return {line:before.split('\n').length-1,character:before.length-before.lastIndexOf('\n')-1};
}
function record(value:unknown):Record<string,unknown>{
  return value && typeof value==='object'?value as Record<string,unknown>:{};
}
export function hoverText(reply:unknown){
  const contents=record(reply).contents;
  return (Array.isArray(contents)?contents:[contents]).map(item=>typeof item==='string'?item:record(item).value)
    .filter((s):s is string=>typeof s==='string').join('\n').trim().slice(0,4096);
}

// Only accept edits representable by the editor's existing single-word replacement.
export function serverSuggestions(reply:unknown,text:string,start:number,caret:number,end:number,local:Suggestion[]){
  const list=Array.isArray(reply)?reply:record(reply).items;
  const result:Suggestion[]=[];
  const seen=new Set<string>();
  const pos=position(text,caret);
  if(Array.isArray(list)&&!record(reply).itemDefaults)for(const raw of list){
    const item=record(raw);
    if(item.insertTextFormat===2||item.command||typeof item.label!=='string')continue;
    if(item.additionalTextEdits&&(!Array.isArray(item.additionalTextEdits)||item.additionalTextEdits.length))continue;
    const edit=record(item.textEdit);
    if(item.textEdit){
      const range=record(edit.range),a=record(range.start),b=record(range.end);
      if(a.line!==pos.line||b.line!==pos.line||a.character!==pos.character+start-caret||
        b.character!==pos.character+end-caret)continue;
    }
    const insert=edit.newText??item.insertText??item.label.trim();
    if(typeof insert!=='string'||!/^[A-Za-z_]\w{0,127}$/.test(insert)||seen.has(insert)||insert===text.slice(start,end))continue;
    seen.add(insert);
    result.push({label:insert,insert,cursor:insert.length,detail:'LSP · '+String(typeof item.detail==='string'?item.detail:item.label).slice(0,100)});
    if(result.length===8)break;
  }
  return {count:result.length,items:[...result,...local.filter(s=>!seen.has(s.label))].slice(0,8)};
}
