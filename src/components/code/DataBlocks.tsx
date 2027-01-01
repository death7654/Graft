import * as Blockly from 'blockly';
import {useEffect,useRef,useState} from 'react';
import {operations,type Operation,type Instruction} from '../../services/dataLab';

const kind='graft_table_operation';
export function DataBlocks({onEdit,run,disabled}:{onEdit:()=>void;run:(steps:Instruction[])=>void;disabled:boolean}){
  const host=useRef<HTMLDivElement>(null);
  const workspace=useRef<Blockly.WorkspaceSvg|null>(null);
  const change=useRef(onEdit);change.current=onEdit;
  const [error,warn]=useState('');
  useEffect(()=>{
    if(!Blockly.Blocks[kind])Blockly.defineBlocksWithJsonArray([{
      type:kind,message0:'%1 column %2 value %3',
      args0:[{type:'field_dropdown',name:'OP',options:operations.map((op,i)=>[op,String(i)])},
        {type:'field_number',name:'COL',value:1,min:1,max:256,precision:1},
        {type:'field_input',name:'ARG',text:''}],
      previousStatement:null,nextStatement:null,colour:173,inputsInline:true
    }]);
    const w=Blockly.inject(host.current!,{renderer:'zelos',sounds:false,trashcan:true,
      media:import.meta.env.DEV?'/node_modules/blockly/media/':'/blockly-media/',
      move:{scrollbars:true,drag:true},zoom:{startScale:.85,controls:true,pinch:true}});
    workspace.current=w;
    w.addChangeListener(e=>{if(!e.isUiEvent){change.current();warn('');}});
    const observer=new ResizeObserver(()=>Blockly.svgResize(w));
    observer.observe(host.current!);
    return ()=>{observer.disconnect();workspace.current=null;w.dispose();};
  },[]);
  function append(){
    const w=workspace.current!;
    const root=w.getTopBlocks(true)[0];
    let tail=root;
    while(tail?.getNextBlock())tail=tail.getNextBlock()!;
    const block=w.newBlock(kind);
    block.initSvg();block.render();
    if(tail)tail.nextConnection!.connect(block.previousConnection!);
    else block.moveBy(12,14);
  }
  function preview(){
    const roots=workspace.current!.getTopBlocks(true);
    if(roots.length!==1){warn('Connect all operations into one stack first.');return;}
    const steps:Instruction[]=[];
    for(let b:Blockly.Block|null=roots[0];b;b=b.getNextBlock()){
      if(b.type!==kind||steps.length>=32){warn('Use up to 32 dataset operations.');return;}
      const op:Operation=operations[Number(b.getFieldValue('OP'))];
      steps.push({op,col:Number(b.getFieldValue('COL'))-1,arg:String(b.getFieldValue('ARG'))});
    }
    run(steps);
  }
  return <section>
    <h4>Build a sequence</h4>
    <p>Columns start at 1 in each step’s input. Only Multiply and Filter contains use the value field. The stack lasts until you leave this tab.</p>
    <div ref={host} style={{height:230,position:'relative'}}/>
    <button className="btn" onClick={append}>Add operation</button>
    <button className="btn" disabled={disabled} onClick={preview}>Preview stack</button>
    {error&&<p role="alert">{error}</p>}
  </section>;
}
