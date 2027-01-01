import {useEffect,useRef,useState} from 'react';
import * as Blockly from 'blockly';
import {numeric,type Table} from '../../services/dataLab';
import {type Recipe,type experiment} from '../../services/learningModels';
import {downloadCopy} from './DataChart';

const stages=['fit','predict','evaluate'];
type Result=ReturnType<typeof experiment>;
const format=(n:number|null)=>n===null?'undefined':String(Number(n.toPrecision(5)));
export function ModelLab({table}:{table:Table}){
  const [recipe,set]=useState<Recipe>({features:table.columns.flatMap((c,i)=>numeric(c.type)&&i<table.columns.length-1?[i]:[]).slice(0,32),
    target:table.columns.length-1,task:'classification',activation:'Relu',seed:42,percent:20,width:4,epochs:15});
  const [result,show]=useState<Result>(),[message,report]=useState(''),[busy,wait]=useState(false);
  const host=useRef<HTMLDivElement>(null),workspace=useRef<Blockly.WorkspaceSvg|null>(null),worker=useRef<Worker|null>(null);
  const patch=(change:Partial<Recipe>)=>{show(undefined);report('');set(old=>({...old,...change}));};
  useEffect(()=>{
    if(!Blockly.Blocks.graft_model_fit)Blockly.defineBlocksWithJsonArray(stages.map((stage,i)=>({
      type:'graft_model_'+stage,message0:['Fit models on training rows','Predict held-out rows','Evaluate predictions'][i],
      colour:[215,178,265][i],...(i?{previousStatement:'model'+i}:{}),...(i<2?{nextStatement:'model'+(i+1)}:{})
    })));
    const w=Blockly.inject(host.current!,{sounds:false,renderer:'zelos',trashcan:false,move:{scrollbars:true,drag:true},
      zoom:{startScale:.8,pinch:true},media:import.meta.env.DEV?'/node_modules/blockly/media/':'/blockly-media/'});
    workspace.current=w;
    let prev:Blockly.BlockSvg|undefined;
    for(const stage of stages){
      const block=w.newBlock('graft_model_'+stage);
      block.setDeletable(false);block.initSvg();block.render();
      if(prev)prev.nextConnection!.connect(block.previousConnection!);else block.moveBy(10,10);
      prev=block;
    }
    const observer=new ResizeObserver(()=>Blockly.svgResize(w));observer.observe(host.current!);
    return ()=>{worker.current?.terminate();worker.current=null;observer.disconnect();w.dispose();};
  },[]);
  function stop(){worker.current?.terminate();worker.current=null;wait(false);}
  function run(){
    const roots=workspace.current?.getTopBlocks(true)??[];
    if(roots.length!==1||workspace.current?.getAllBlocks(false).length!==3){report('Reconnect Fit → Predict → Evaluate.');return;}
    try{
      show(undefined);report('');wait(true);
      const w=new Worker(new URL('../../services/model.worker.ts',import.meta.url),{type:'module'});
      worker.current=w;
      w.onmessage=e=>{if(worker.current===w){stop();show(e.data.result);report(e.data.error??'Training finished.');}};
      w.onerror=()=>{if(worker.current===w){stop();report('Training worker unavailable.');}};
      w.postMessage({table,recipe});
    }catch(e){stop();report(String(e));}
  }
  return <section className="model-lab">
    <h3>Compare models</h3>
    <p>Local JavaScript worker · no packages, network or native runtime. Training fits missing-value means and scaling before predicting untouched test rows. Missing targets are excluded.</p>
    <fieldset disabled={busy}>
      <label>Task <select value={recipe.task} onChange={e=>patch({task:e.target.value as Recipe['task']})}>
        <option value="classification">Classification</option><option value="regression">Regression</option></select></label>
      <label>Target <select value={recipe.target} onChange={e=>patch({target:+e.target.value,features:recipe.features.filter(i=>i!==+e.target.value)})}>
        {table.columns.map((c,i)=><option key={i} value={i}>{c.name}</option>)}</select></label>
      <details open><summary>Numeric features ({recipe.features.length})</summary>
        {table.columns.map((c,i)=>i!==recipe.target&&<label key={i}><input type="checkbox" checked={recipe.features.includes(i)}
          onChange={e=>patch({features:e.target.checked?[...recipe.features,i]:recipe.features.filter(j=>j!==i)})}/>{c.name}</label>)}
      </details>
      {(['seed','percent','width','epochs'] as const).map((key,i)=><label key={key}>{['Seed','Test %','Hidden units','Epochs'][i]}
        <input type="number" value={recipe[key]} onChange={e=>patch({[key]:+e.target.value})}/></label>)}
      <label>ActFunction <select value={recipe.activation} onChange={e=>patch({activation:e.target.value as Recipe['activation']})}><option>Relu</option><option>Linear</option></select></label>
      <details><summary>Use a Rust NueralNetwork example</summary>
        <p>Select a Rust file with ActFunction and NueralNetwork declarations to reuse its activation choice. Source is inspected only. Weights are initialized from the seed.</p>
        <input type="file" accept=".rs" onChange={async e=>{
          const file=e.target.files?.[0];if(!file)return;
          if(file.size>1000000){report('Choose a Rust example under 1 MB.');return;}
          try{
            const source=await file.text();
            if(!/\benum\s+ActFunction\b/.test(source)||!/\bstruct\s+NueralNetwork\b/.test(source)||!/\blayers\s*:\s*Vec\s*<\s*Vec\s*</.test(source))throw Error('Expected ActFunction and NueralNetwork with nested vector layers.');
            const activation=source.match(/ActFunction::(Relu|Linear)\b/)?.[1];
            if(worker.current)return;
            if(activation)patch({activation:activation as Recipe['activation']});
            report(activation?'Selected '+activation:'Compatible layer declaration. Choose Relu or Linear above.');
          }catch(error){report(String(error));}
        }}/>
      </details>
    </fieldset>
    <div ref={host} style={{height:150,position:'relative'}} aria-label="Fit, predict and evaluate blocks"/>
    <button className="btn" disabled={busy} onClick={run}>Run pipeline</button>
    <button className="btn" disabled={!busy} onClick={()=>{stop();report('Cancelled');}}>Cancel</button>
    <p role="status">{message}</p>
    {result&&<Results recipe={recipe} result={result}/>}
    <label>Reload recipe on the same ordered columns
      <input type="file" accept=".json" disabled={busy} onChange={async e=>{
        const file=e.target.files?.[0];if(!file)return;
        try{
          if(file.size>100000)throw Error('Recipe too large.');
          const {version,recipe:r}=JSON.parse(await file.text());
          if(version!==1||!Array.isArray(r.features)||r.features.length>32||![...r.features,r.target].every(i=>Number.isInteger(i)&&!!table.columns[i])||
            ![r.seed,r.percent,r.width,r.epochs].every(Number.isSafeInteger)||!['Relu','Linear'].includes(r.activation)||!['classification','regression'].includes(r.task))throw Error('Incompatible recipe.');
          if(!worker.current)patch({features:r.features,target:r.target,seed:r.seed,percent:r.percent,width:r.width,epochs:r.epochs,activation:r.activation,task:r.task});
        }catch(error){report(String(error));}
      }}/>
    </label>
  </section>;
}

function Results({recipe:r,result:d}:{recipe:Recipe;result:Result}){
  const k=d.labels.length;
  const peak=Math.max(...d.losses,1e-10);
  return <>
    <p>{d.train} training · {d.test} test · {d.excluded} excluded</p>
    <div className="tensor-flow">{['Input '+r.features.length,r.activation+' '+r.width,(k?'Softmax ':'Linear ')+(k||1)].map((name,i)=><span key={i}>{name}<br/>[{d.train}, {[r.features.length,r.width,k||1][i]}]</span>)}</div>
    <LayerMap result={d}/>
    <p>First test row · hidden activations {d.activation.hidden.map(format).join(', ')} → {d.activation.out.map(format).join(', ')}</p>
    <svg role="img" aria-label="Training loss over epochs" viewBox="0 0 320 95" width="100%">
      <polyline points={d.losses.map((v,i)=>(10+300*i/Math.max(1,d.losses.length-1))+','+(80-70*v/peak)).join(' ')} stroke="var(--acc)" fill="none" strokeWidth="2"/>
    </svg>
    <details><summary>{k?'Cross entropy':'Standardized mean squared error'} · {format(d.losses[0])} → {format(d.losses[d.losses.length-1])}</summary>
      {d.losses.map((loss,i)=><div key={i}>Epoch {i+1} · {format(loss)}</div>)}</details>
    <p>{k?'Accuracy is the fraction correct. Precision counts correct predictions within each predicted class. Recall counts recovered cases per actual class. Both are macro averages, with zero for empty denominators.':'MAE averages absolute errors. RMSE emphasizes large misses. R² compares with the test mean and is undefined for constant targets.'}</p>
    {d.models.map(model=><section key={model.name}><h4>{model.name}</h4>
      <p>{Object.entries(model.scores).map(([name,v])=>name+' '+format(v as number|null)).join(' · ')}</p>
      {'matrix' in model&&model.matrix&&<details><summary>Confusion matrix</summary><table><caption>Actual rows · predicted columns</caption>
        <thead><tr><th>Class</th>{d.labels.map(l=><th key={l}>{l}</th>)}</tr></thead>
        <tbody>{model.matrix.map((row,i)=><tr key={i}><th>{d.labels[i]}</th>{row.map((v,j)=><td key={j}>{v}</td>)}</tr>)}</tbody>
      </table></details>}</section>)}
    <details><summary>Network predictions · first 25 test rows</summary>{d.rows.map(v=><p key={v.id}>Row {v.id+1} · actual {v.actual} · predicted {v.prediction}</p>)}</details>
    <button className="btn" onClick={()=>downloadCopy('graft-experiment.json',JSON.stringify({version:1,recipe:r,train:d.train,test:d.test,
      metrics:d.models.map(({name,scores})=>({name,scores})),losses:d.losses},null,2),'application/json')}>Export recipe and metrics</button>
    <p>Reuse with the same data and row order. Rows and labels are omitted.</p>
  </>;
}

function LayerMap({result}:{result:Result}){
  const [selected,select]=useState(1);
  const groups=[result.activation.input,result.activation.hidden,result.activation.out];
  const names=['Scaled input','Hidden layer','Output'];
  const point=(layer:number,i:number)=>({x:44+layer*115,y:18+(i+.5)*140/Math.min(8,groups[layer].length)});
  return <section>
    <svg viewBox="0 0 320 170" role="img" aria-label="Dense network connections. Up to eight units shown per layer.">
      {groups.slice(0,2).map((layer,l)=>layer.slice(0,8).flatMap((_,i)=>groups[l+1].slice(0,8).map((_,j)=>{
        const a=point(l,i),b=point(l+1,j);
        return <line key={l+'-'+i+'-'+j} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="currentColor" opacity=".17"/>;
      })))}
      {groups.map((layer,l)=>layer.slice(0,8).map((value,i)=>{
        const p=point(l,i);
        return <circle key={l+'-'+i} cx={p.x} cy={p.y} r={4+3*Math.min(1,Math.abs(value))}
          fill={l===selected?'var(--acc)':'var(--side)'} stroke="currentColor"><title>{names[l]} {i+1} · {format(value)}</title></circle>;
      }))}
    </svg>
    <small>First eight units per layer. Larger circles mean higher absolute activation, capped at 1.</small>
    <div>{names.map((name,i)=><button className="btn" key={name} aria-pressed={selected===i} onClick={()=>select(i)}>{name}</button>)}</div>
    <output>{groups[selected].map(format).join(' · ')}</output>
  </section>;
}
