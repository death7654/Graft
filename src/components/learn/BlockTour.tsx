import {useEffect,useRef,useState} from 'react';
import * as Blockly from 'blockly';
import {runProgram} from '../../engine/interpreter';

const tourKey='graft-connect-tour-v1';
function savedStep(){
  try{return Math.max(0,Math.min(3,Number(localStorage.getItem(tourKey))|0));}catch{return 0;}
}
const print='graft_tour_print', number='graft_tour_number';
function register(){
  if(!Blockly.Blocks[print])Blockly.Blocks[print]={init(this:Blockly.Block){
    this.appendValueInput('VALUE').setCheck('Number').appendField('Print');
    this.setColour(265);
    this.setTooltip('Print shows a value in Output.');
  }};
  if(!Blockly.Blocks[number])Blockly.Blocks[number]={init(this:Blockly.Block){
    this.appendDummyInput().appendField(new Blockly.FieldLabelSerializable('7'),'N');
    this.setOutput(true,'Number');
    this.setColour(210);
    this.setTooltip('This block supplies the number 7.');
  }};
}

export function BlockTour({finish}:{finish:()=>void}){
  const host=useRef<HTMLDivElement>(null);
  const workspace=useRef<Blockly.WorkspaceSvg|null>(null);
  const [stage,setStage]=useState(0);
  const [guess,setGuess]=useState('');
  const [output,setOutput]=useState('');
  const [misses,miss]=useState(0);
  const [muted,mute]=useState(false);
  const [error,report]=useState('');
  const hint=stage===0?'Choose Add Print to put an instruction on the canvas.':
    stage===1?'Add a number. Values fit into the matching socket on the right of Print.':
    stage===2?'Drag the blue number into Print until it snaps in, or use Connect blocks.':
    'Read the number inside Print. Predict what will appear when you run it.';
  useEffect(()=>{
    const el=host.current!;
    register();
    const ws=Blockly.inject(el,{sounds:false,trashcan:false,scrollbars:true,move:{drag:true,wheel:false},
      grid:{spacing:18,length:2,colour:'#cad1de',snap:false},renderer:'zelos'});
    workspace.current=ws;
    const resume=savedStep();
    for(let i=0;i<resume;i++)advance(ws);
    const update=()=>{
      const a=ws.getBlocksByType(print,false)[0];
      const b=ws.getBlocksByType(number,false)[0];
      const position=!a?0:!b?1:a.getInputTargetBlock('VALUE')===b?3:2;
      setStage(position);
      try{localStorage.setItem(tourKey,String(position));}catch{/* Session only */}
      setOutput('');setGuess('');
    };
    update();
    const changed=(event:Blockly.Events.Abstract)=>{
      if(!event.isUiEvent)update();
    };
    ws.addChangeListener(changed);
    const observer=new ResizeObserver(()=>Blockly.svgResize(ws));
    observer.observe(el);
    return ()=>{observer.disconnect();ws.removeChangeListener(changed);workspace.current=null;ws.dispose();};
  },[]);
  function advance(ws:Blockly.WorkspaceSvg){
    const a=ws.getBlocksByType(print,false)[0];
    const b=ws.getBlocksByType(number,false)[0];
    if(!a||!b){
      const block=ws.newBlock(!a?print:number);
      block.initSvg();block.render();block.moveBy(24,!a?22:100);
    }else if(!a.getInputTargetBlock('VALUE')){
      a.getInput('VALUE')!.connection!.connect(b.outputConnection!);
    }
  };
  function run(){
    const b=workspace.current?.getBlocksByType(print,false)[0]?.getInputTargetBlock('VALUE');
    if(!b)return;
    const value=Number(b.getFieldValue('N'));
    const trace=runProgram([{kind:'print',id:'tutorial-print',value:{k:'num',v:value}}]);
    const result=trace[trace.length-1].output.join('').trim();
    setOutput(result);
    if(Number(guess)!==Number(result)){
      miss(n=>n+1);report('Try again. Print shows the value inside its socket.');
    }else report('');
  }
  return <>
    <div className="guide-progress">Step {stage+1} of 4 {[0,1,2,3].map(n=><i key={n} data-active={stage>=n}/>)}</div>
    <p aria-live="polite">{hint}</p>
    <div className="tour-canvas" ref={host} aria-label="Practice canvas"/>
    {stage<3?<button className="primary" onClick={()=>{if(workspace.current)advance(workspace.current);}}>{['Add Print','Add number','Connect blocks'][stage]}</button>:
      <form onSubmit={e=>{e.preventDefault();run();}}>
        <label>Your prediction<input required pattern="[0-9]+" inputMode="numeric" value={guess}
          onChange={e=>{setGuess(e.target.value);setOutput('');}}/></label>
        <button className="primary">Run blocks</button>
      </form>}
    <div role="status">{output&&<p>Output · <strong>{output}</strong> {error||'Correct! You connected a value to an instruction.'}</p>}</div>
    {misses>=2&&!muted&&error&&<p>Hint: the starting number is 7. Look at the blue block for the current value. <button onClick={()=>mute(true)}>Dismiss hint</button></p>}
    <div className="guide-actions">
      <button onClick={()=>{workspace.current?.clear();miss(0);report('');}}>Start over</button>
      <button onClick={()=>{
        if(output&&!error){try{localStorage.removeItem(tourKey);}catch{/* Session only */}}
        finish();
      }}>{output&&!error?'Continue to variables':'Skip to variables'}</button>
    </div>
  </>;
}
