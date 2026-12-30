import {useState} from 'react';
import type {LanguageConfigJSON,CustomBlockDef} from '../../types';
import {designBlock} from '../../languages/blockDesign';

export function BlockDesigner({pack,review}:{pack:LanguageConfigJSON;review:(pack:LanguageConfigJSON)=>void}){
  const [id,identify]=useState(''),[label,name]=useState(''),[template,code]=useState(''),[close,end]=useState('');
  const [shape,change]=useState<CustomBlockDef['shape']>('statement');
  const [simulation,simulate]=useState<'native'|'print'|'assign'|'times'>('native');
  const [guided,guide]=useState(false);
  const [source,example]=useState(''),[hint,prompt]=useState(''),[explanation,explain]=useState('');
  const [tooltip,describe]=useState('');
  const [error,report]=useState('');
  const inputs=[...new Set(Array.from(template.matchAll(/\{(\w+)\}/g),m=>m[1]))];
  return <details className="designer"><summary>Design a custom block</summary>
    <form onSubmit={e=>{
      e.preventDefault();
      try{review(designBlock(pack,id,label,shape,template,close,{simulation,tooltip,
        lesson:guided&&simulation!=='native'?{title:label,source,hint,explanation}:undefined}));report('');}
      catch(err){report(String(err));}
    }}>
      <label>Block ID<input required value={id} onChange={e=>identify(e.target.value)} placeholder="draw_point"/></label>
      <label>Label<input required value={label} onChange={e=>name(e.target.value)} placeholder="Draw point"/></label>
      <label>Shape<select value={shape} onChange={e=>{change(e.target.value as typeof shape);simulate("native");}}>
        <option value="statement">Statement</option><option value="value">Value</option><option value="container">Container</option>
      </select></label>
      <label>{pack.name} template<input required value={template} onChange={e=>code(e.target.value)} placeholder="point({x}, {y})"/></label>
      {shape==='container'&&<label>Closing line<input value={close} onChange={e=>end(e.target.value)}/></label>}
      <label>Learning tip<input maxLength={600} value={tooltip} onChange={e=>describe(e.target.value)} placeholder="What should the learner notice?"/></label>
      {shape!=='value'&&<label>Simulator behavior<select value={simulation} onChange={e=>simulate(e.target.value as typeof simulation)}>
        <option value="native">Native only</option>
        {shape==='statement'?<>
          <option value="print">Print {'{value}'}</option>
          <option value="assign">Assign {'{value}'} to {'{name}'}</option>
        </>:<option value="times">Repeat {'{count}'} times with zero-based {'{index}'}</option>}
      </select></label>}
      {simulation!=='native'&&<>
        <label><input type="checkbox" checked={guided} onChange={e=>guide(e.target.checked)}/> Add a prediction exercise</label>
        {guided&&<>
          <label>Example with printed output<textarea required rows={5} maxLength={8000} value={source} onChange={e=>example(e.target.value)}/></label>
          <label>Hint<input required maxLength={600} value={hint} onChange={e=>prompt(e.target.value)}/></label>
          <label>Solution explanation<input required maxLength={600} value={explanation} onChange={e=>explain(e.target.value)}/></label>
        </>}
      </>}
      <div className="block-sample">{label||'Block preview'} {inputs.map(x=><span key={x}>{x}</span>)}{shape==='container'&&<div>Nested blocks</div>}</div>
      <small>Use the exact placeholders shown for the behavior. The simulator follows your choice. Check that the template does the same in {pack.name}.</small>
      {error&&<p role="alert">{error}</p>}
      <button className="btn">Review updated pack</button>
    </form>
  </details>;
}
