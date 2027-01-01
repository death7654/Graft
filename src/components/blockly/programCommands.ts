import {ArrangeEvent} from './arrangeStacks';
import * as Blockly from 'blockly';
import type {SourceRecord} from '../../languages/sourceIR';
import type {Stmt} from '../../types';
import {canonical} from '../../types/equivalence';

import type {EntryChange} from './fileCommands';

type Replace={type:'replace';pin?:EntryChange;program:Stmt[];entry:boolean;previousMain?:boolean;hasMain?:boolean;previousSource?:SourceRecord;source?:SourceRecord};
export type StoredHistory={file:number;language:string;data:string};
type Metadata=Pick<Replace,'pin'|'previousMain'|'hasMain'|'previousSource'|'source'>;
const supported=new Set<string>([Blockly.Events.BLOCK_CREATE,Blockly.Events.BLOCK_CHANGE,Blockly.Events.BLOCK_DELETE,Blockly.Events.BLOCK_MOVE]);
type Snapshot=ReturnType<typeof Blockly.serialization.workspaces.save>;
type Restored={type:'restored';pin?:EntryChange;source?:SourceRecord;program:Stmt[];hasMain?:boolean;revision:number};

// Keep one serialized side of a replacement. Ordinary Blockly events above it
// must be undone first, so the other side can be captured at replay time.
class ReplaceEvent extends Blockly.Events.Abstract {
  override type='graft_replace';
  override isBlank=false;
  constructor(workspace:Blockly.Workspace,private snapshot:Snapshot,readonly metadata:Metadata,
    private replay:(state:Snapshot,forward:boolean)=>Snapshot){
    super();
    this.workspaceId=workspace.id;
    this.group='';
    this.recordUndo=true;
  }
  save(){return {type:this.type,snapshot:this.snapshot,metadata:this.metadata};}
  override run(forward:boolean){this.snapshot=this.replay(this.snapshot,forward);}
}
type Event=Restored|{type:'committed';revision:number}|{type:'rejected';reason:string};
type Adapter={
  encode:(program:Stmt[],entry:boolean)=>object;
  decode:(workspace:Blockly.Workspace)=>Stmt[];
};

// Per-editor ownership prevents commands in a second window from touching the first.
export class ProgramCommands {
  private target?:{workspace:Blockly.Workspace;adapter:Adapter};
  private listeners=new Set<(event:Event)=>void>();
  private revision=0;
  private busy=false;
  bind(workspace:Blockly.Workspace,adapter:Adapter){
    const binding={workspace,adapter};
    this.target=binding;
    // Snapshot history must not grow without bound on repeated source edits.
    workspace.MAX_UNDO=Math.min(workspace.MAX_UNDO,100);
    return ()=>{if(this.target===binding)this.target=undefined;};
  }
  subscribe(listener:(event:Event)=>void){
    this.listeners.add(listener);
    return ()=>{this.listeners.delete(listener);};
  }
  private emit(event:Event){
    for(const listener of this.listeners){
      try{listener(event);}catch(error){console.error('Workspace observer failed',error);}
    }
  }
  private cache=new Map<number,StoredHistory>();
  private active?:{file:number;language:string};
  constructor(records?:StoredHistory[]){
    if(Array.isArray(records))for(const record of records){
      if(Number.isSafeInteger(record?.file)&&record.file>=0&&typeof record.data==='string')this.keep(record);
    }
  }
  private keep(record:StoredHistory){
    this.cache.delete(record.file);
    if(record.data.length>2_000_000)return;
    this.cache.set(record.file,record);
    let size=0;
    for(const item of this.cache.values())size+=item.data.length;
    for(const item of this.cache.values()){
      if(size<=6_000_000)break;
      size-=item.data.length;
      this.cache.delete(item.file);
    }
  }
  private checkpoint(){
    if(!this.active||!this.target)return;
    const {workspace:w}=this.target;
    const undo=w.getUndoStack(),redo=w.getRedoStack();
    this.cache.delete(this.active.file);
    if(!undo.length&&!redo.length)return;
    const encode=(event:Blockly.Events.Abstract)=>{
      if(event instanceof ReplaceEvent||event instanceof ArrangeEvent)return event.save();
      if(!supported.has(event.type))throw Error('Unsupported Blockly history event');
      return event.toJson();
    };
    try{
      const data=JSON.stringify({schema:1,version:Blockly.VERSION,state:Blockly.serialization.workspaces.save(w),
        undo:undo.map(encode),redo:redo.map(encode)});
      this.keep({...this.active,data});
    }catch(error){console.warn('Skipped block history',error);}
  }
  suspend(){this.checkpoint();this.active=undefined;}
  histories(){this.checkpoint();return [...this.cache.values()];}
  resetHistory(records?:StoredHistory[]){
    this.cache=new ProgramCommands(records).cache;
    this.active=undefined;
    this.target?.workspace.clearUndo();
  }
  removeFile(index:number){
    const records=[...this.cache.values()];
    this.resetHistory();
    for(const item of records)if(item.file!==index)this.keep({...item,file:item.file>index?item.file-1:item.file});
  }
  changeLanguage(language:string){
    if(!this.active||this.active.language===language)return;
    this.clearHistory();
    this.active.language=language;
  }
  clearHistory(){
    if(this.active)this.cache.delete(this.active.file);
    this.target?.workspace.clearUndo();
  }
  private replacement(w:Blockly.Workspace,state:Snapshot,meta:Metadata){
    return new ReplaceEvent(w,state,meta,(snapshot,forward)=>
      this.restore(snapshot,forward?meta.hasMain:meta.previousMain,forward?meta.source:meta.previousSource,
        !meta.pin||forward?meta.pin:{from:meta.pin.to,to:meta.pin.from}));
  }
  enterFile(file:number,language:string,program:Stmt[]|undefined,entry:boolean){
    if(!this.target)return false;
    const {workspace:w,adapter}=this.target;
    if(this.active?.file===file)this.cache.delete(file);
    else this.checkpoint();
    this.active={file,language};
    w.clearUndo();
    const record=this.cache.get(file);
    this.cache.delete(file);
    if(!program||record?.language!==language)return false;
    Blockly.Events.disable();
    try{
      const saved=JSON.parse(record.data);
      if(saved.schema!==1||saved.version!==Blockly.VERSION||!saved.state)return false;
      const stage=new Blockly.Workspace();
      try{
        Blockly.serialization.workspaces.load(saved.state,stage);
        if(stage.getTopBlocks(false).some(b=>b.type==='program_entry')!==entry||
          inventory(adapter.decode(stage))!==inventory(program))return false;
      }finally{stage.dispose();}
      const decode=(items:unknown)=>{
        if(!Array.isArray(items)||items.length>w.MAX_UNDO)throw Error('Invalid undo stack');
        return items.map(item=>{
          if(item.type==='graft_arrange')return new ArrangeEvent(w,item.moves);
          if(item.type==='graft_replace'&&item.snapshot&&item.metadata)return this.replacement(w,item.snapshot,item.metadata);
          if(!supported.has(item.type))throw Error('Unsupported event');
          return Blockly.Events.fromJson(item,w);
        });
      };
      const undo=decode(saved.undo),redo=decode(saved.redo);
      Blockly.serialization.workspaces.load(saved.state,w);
      w.getUndoStack().push(...undo);
      w.getRedoStack().push(...redo);
      return true;
    }catch(error){console.warn('Discarded stale block history',error);return false;}
    finally{Blockly.Events.enable();}
  }
  private restore(state:Snapshot,hasMain?:boolean,source?:SourceRecord,pin?:EntryChange){
    if(!this.target||this.busy)throw Error('Cannot replay this workspace change.');
    const {workspace,adapter}=this.target;
    const previous=Blockly.serialization.workspaces.save(workspace);
    this.busy=true;
    try{
      let program:Stmt[];
      Blockly.Events.disable();
      try{
        Blockly.serialization.workspaces.load(state,workspace);
        program=adapter.decode(workspace);
      }catch(error){
        Blockly.serialization.workspaces.load(previous,workspace);
        throw error;
      }finally{Blockly.Events.enable();}
      this.emit({type:'restored',pin,program,hasMain,source,revision:++this.revision});
      return previous;
    }finally{this.busy=false;}
  }
  stage(program:Stmt[],entry:boolean){
    if(!this.target||this.busy)throw Error('Wait for the block workspace to be ready.');
    const {adapter}=this.target;
    const state=adapter.encode(program,entry);
    Blockly.Events.disable();
    try{
      const stage=new Blockly.Workspace();
      try{
        Blockly.serialization.workspaces.load(state,stage);
        validateInventory(stage,adapter.decode(stage),inventory(program),entry);
      }finally{stage.dispose();}
    }finally{Blockly.Events.enable();}
  }
  // React can still be waiting for the frame that publishes the latest drag.
  // Never decode a workspace still bound to the previous tab or language.
  snapshotProgram(file:number,language:string,fallback:Stmt[]){
    if(!this.target||this.active?.file!==file||this.active.language!==language)return fallback;
    return this.currentProgram();
  }
  currentProgram(){
    if(!this.target||this.busy)throw Error('Wait for the block workspace to be ready.');
    return this.target.adapter.decode(this.target.workspace);
  }
  dispatch(command:Replace){
    if(!this.target)throw Error('Wait for the block workspace to load.');
    if(this.busy)throw Error('A workspace change is in progress.');
    this.busy=true;
    try{
      const {workspace,adapter}=this.target;
      const state=adapter.encode(command.program,command.entry);
      const expected=inventory(command.program);
      const load=(target:Blockly.Workspace)=>{
        Blockly.serialization.workspaces.load(state,target);
        const result=adapter.decode(target);
        validateInventory(target,result,expected,command.entry);
        return result;
      };
      let program:Stmt[];
      let saved:Snapshot;
      Blockly.Events.disable();
      try{
        const stage=new Blockly.Workspace();
        try{load(stage);}finally{stage.dispose();}
        saved=Blockly.serialization.workspaces.save(workspace);
        try{program=load(workspace);}
        catch(error){
          Blockly.serialization.workspaces.load(saved,workspace);
          throw error;
        }
      }finally{Blockly.Events.enable();}
      const {previousMain,hasMain=command.entry,previousSource,source}=command;
      const event=this.replacement(workspace,saved,{pin:command.pin,previousMain,hasMain,previousSource,source});
      workspace.fireChangeListener(event);
      this.emit({type:'committed',revision:++this.revision});
      return program;
    }catch(error){
      this.emit({type:'rejected',reason:String(error)});
      throw error;
    }finally{this.busy=false;}
  }
}

function validateInventory(target:Blockly.Workspace,result:Stmt[],expected:string,entry:boolean){
  const markers=target.getBlocksByType('program_entry',false);
  if(markers.length!==Number(entry)||markers.some(block=>block.getParent()))
    throw Error('Conversion would change the program entry point.');
  if(inventory(result)!==expected)throw Error('Conversion would drop or change a statement. The draft was kept.');
}

function inventory(program:Stmt[]){
  // Only independent roots may move. Preserve statement order within execution threads.
  const main:string[]=[],file:string[]=[],definitions:string[]=[];
  for(const s of program){
    const group=s.kind==='function'||s.sourceScope==='definition'?definitions:s.sourceScope==='file'?file:main;
    group.push(canonical(s));
  }
  return JSON.stringify([main,file,definitions.sort()]);
}
