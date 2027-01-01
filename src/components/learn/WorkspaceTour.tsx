import {useLayoutEffect,useRef,useState} from 'react';
import './workspaceTour.css';

const stops=[
  {id:'home',selectors:['.studio-brand','.hamburger'],name:'Find your way home',text:'Open Graft home for examples, recent work and lessons. On a phone, open Menu and choose Home dashboard.'},
  {id:'layout',selectors:['.display-picker','.bottomnav'],name:'Choose how to work',text:'Blocks lets you build by connecting pieces. Code shows the text version. On a larger screen, Split keeps both in view.'},
  {id:'build',selectors:['.blockly-host .blocklyToolboxDiv','.ed-input','.blockly-host'],name:'Build one instruction',text:'Choose a toolbox category and drag Print into the workspace. A number or some text inside Print tells it what to display.'},
  {id:'language',selectors:['.language-choice'],name:'Choose a language',text:'This menu selects the language used for your project. Start with the current language while you learn the blocks.'},
  {id:'run',selectors:['.runbar .go','.runbar'],name:'Run your program',text:'Run plays the simulation. Use Pause to stop at an interesting moment. You can always reset the simulation without deleting your blocks.'},
  {id:'step',selectors:['.runbar [aria-label="Step"]'],name:'Take one step',text:'Next line runs a single instruction. Watch the highlighted block and the values that change. Step back to compare before and after.'},
  {id:'output',selectors:['.live-output','.navbar [aria-label="Output"]','.bottomnav button:nth-child(4)'],name:'Read the result',text:'Output shows what your program prints. If it is empty, try adding a Print block. Ready to connect one in a separate practice area?'}
];
const key='graft-workspace-tour-v1';
function read(){
  try{return Math.max(0,stops.findIndex(stop=>stop.id===localStorage.getItem(key)));}catch{return 0;}
}

export default function WorkspaceTour({close,practice}:{close:()=>void;practice:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  const card=useRef<HTMLElement>(null);
  const [index,move]=useState(read);
  const [target,setTarget]=useState<{rect:DOMRect;selector:string}|null>(null);
  const step=stops[index];
  const last=index===stops.length-1;
  const finish=(fn:()=>void)=>{
    try{localStorage.removeItem(key);}catch{/* optional */}
    fn();
  };
  useLayoutEffect(()=>{
    const el=dialog.current!;
    el.showModal();
    return ()=>el.close();
  },[]);
  useLayoutEffect(()=>{
    try{localStorage.setItem(key,step.id);}catch{/* optional */}
    const el=dialog.current!;
    const box=card.current!;
    const place=()=>{
      let found=null;
      for(const selector of step.selectors){
        const rect=document.querySelector(selector)?.getBoundingClientRect();
        if(rect&&rect.width&&rect.height&&rect.top>=0&&rect.bottom<=innerHeight+1&&rect.left>=0&&rect.right<=innerWidth+1){
          found={rect,selector};break;
        }
      }
      setTarget(found);
      const rect=found?.rect;
      const below=rect?innerHeight-rect.bottom:0;
      const above=rect?rect.top:0;
      const middle=(innerHeight-box.offsetHeight)/2;
      let top=middle,left=(innerWidth-box.offsetWidth)/2;
      if(rect){
        if(below>box.offsetHeight+24)top=rect.bottom+14;
        else if(above>box.offsetHeight+24)top=rect.top-box.offsetHeight-14;
        else if(innerWidth-rect.right>box.offsetWidth+24)left=rect.right+14;
        else if(rect.left>box.offsetWidth+24)left=rect.left-box.offsetWidth-14;
        if(top!==middle)left=rect.left+rect.width/2-box.offsetWidth/2;
      }
      box.style.top=Math.max(10,top)+'px';
      box.style.left=Math.max(10,Math.min(left,innerWidth-box.offsetWidth-10))+'px';
    };
    place();
    const observer=new ResizeObserver(place);
    observer.observe(box);
    observer.observe(el);
    window.addEventListener('resize',place);
    box.focus({preventScroll:true});
    return ()=>{observer.disconnect();window.removeEventListener('resize',place);};
  },[step]);
  return <dialog className="workspace-tour" ref={dialog} aria-labelledby="tour-heading" onCancel={close}
    onKeyDown={e=>{
      e.stopPropagation();
      if(e.key==='ArrowLeft'&&index>0)move(index-1);
      if(e.key==='ArrowRight'&&!last)move(index+1);
    }}>
    {target&&<div aria-hidden="true" className="tour-ring" style={{
      left:target.rect.left,top:target.rect.top,width:target.rect.width,height:target.rect.height
    }}/>}
    <section ref={card} tabIndex={-1} aria-live="polite">
      <header><small>Workspace tour · {index+1} / {stops.length}</small>
        <button aria-label="Pause tour" onClick={close}>×</button></header>
      <h2 id="tour-heading">{step.name}</h2>
      <p>{target?.selector==='.ed-input'?'This is the code editor. Type a change, then choose Apply to blocks. Revert restores the previous code.':step.text}</p>
      {!target&&<small>This control is hidden in the current layout.</small>}
      <footer>
        {index>0&&<button onClick={()=>move(index-1)}>Back</button>}
        <button onClick={()=>finish(close)}>{last?'Done':'Skip tour'}</button>
        <button className="tour-next" onClick={()=>last?finish(practice):move(index+1)}>{last?'Try blocks':'Next'} →</button>
      </footer>
    </section>
  </dialog>;
}
