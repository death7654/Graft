import type {resolveModules} from '../../languages/project';

export type LibraryIndex=Pick<ReturnType<typeof resolveModules>,'defs'|'entry'>;
export const pageSize=30;

// Read the project index lazily. No additional parsing on workspace changes.
export function libraryItems(index?:LibraryIndex,page=0,limit=pageSize){
  const items:Record<string,unknown>[]=[];
  if(index){
    const {entry,defs}=index;
    const counts=new Map<string,number>();
    for(const list of defs.values())for(const fn of list)counts.set(fn.name,(counts.get(fn.name)??0)+1);
    let n=0,conflicts=false;
    for(const [file,list] of defs){
      let heading=false;
      for(const fn of list){
        // Calls in Graft resolve by bare name. Never offer an ambiguous target.
        if(counts.get(fn.name)!==1){conflicts=true;continue;}
        if(n++<page*limit)continue;
        if(n>(page+1)*limit){
          items.push({kind:'button',text:'Next functions',callbackKey:'LIBRARY_NEXT'});
          break;
        }
        if(!heading){
          items.push({kind:'label',text:file===entry?'This file':file.original?.path??file.name});
          heading=true;
        }
        const fields={NAME:fn.name,ARGS:fn.params.join(', ')};
        items.push({kind:'block',type:'function_call',fields});
        items.push({kind:'block',type:'function_call_value',fields});
      }
      if(n>(page+1)*limit)break;
    }
    if(page)items.unshift({kind:'button',text:'Previous functions',callbackKey:'LIBRARY_PREV'});
    if(conflicts)items.push({kind:'label',text:'Rename duplicate functions to use them here.'});
  }
  if(!items.length)items.push({kind:'label',text:'Open a project or define a function first.'});
  return items;
}
