import type {SavedProject} from './tauriBridge';

type Target={root:string;name:string;revision:string};

// Never reuse a revision for a different directory, imported snapshot or new project.
export class ProjectSession {
  private generation=0;
  private baseline?:Target;
  private pending=false;
  reset(target?:Target){
    this.generation++;
    this.baseline=target;
    this.pending=false;
  }
  async save(root:string,name:string,write:(expected?:string)=>Promise<SavedProject>){
    if(this.pending)throw Error('A save is already in progress.');
    this.pending=true;
    const at=this.generation;
    const previous=this.baseline;
    const expected=previous?.root===root&&previous.name===name?previous.revision:undefined;
    try{
      const result=await write(expected);
      if(at!==this.generation)return;
      this.baseline={root,name,revision:result.revision};
      return result.path;
    }catch(error){
      if(at===this.generation)throw error;
    }finally{
      if(at===this.generation)this.pending=false;
    }
  }
}
