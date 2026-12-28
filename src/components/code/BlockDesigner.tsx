import {useState} from 'react';
import type {LanguageConfigJSON,CustomBlockDef} from '../../types';
import {designBlock} from '../../languages/sdk';

export function BlockDesigner({pack,review}:{pack:LanguageConfigJSON;review:(pack:LanguageConfigJSON)=>void}){
  const [id,identify]=useState(''),[label,name]=useState(''),[template,code]=useState(''),[close,end]=useState('');
  const [shape,change]=useState<CustomBlockDef['shape']>('statement');
  const [error,report]=useState('');
  const inputs=[...new Set(Array.from(template.matchAll(/\{(\w+)\}/g),m=>m[1]))];
  return <details className="designer"><summary>Design a custom block</summary>
    <form onSubmit={e=>{
      e.preventDefault();
      try{review(designBlock(pack,id,label,shape,template,close));report('');}
      catch(err){report(String(err));}
    }}>
      <label>Block ID<input required value={id} onChange={e=>identify(e.target.value)} placeholder="draw_point"/></label>
      <label>Label<input required value={label} onChange={e=>name(e.target.value)} placeholder="Draw point"/></label>
      <label>Shape<select value={shape} onChange={e=>change(e.target.value as typeof shape)}>
        <option value="statement">Statement</option><option value="value">Value</option><option value="container">Container</option>
      </select></label>
      <label>{pack.name} template<input required value={template} onChange={e=>code(e.target.value)} placeholder="point({x}, {y})"/></label>
      {shape==='container'&&<label>Closing line<input value={close} onChange={e=>end(e.target.value)}/></label>}
      <div className="block-sample">{label||'Block preview'} {inputs.map(x=><span key={x}>{x}</span>)}{shape==='container'&&<div>Nested blocks</div>}</div>
      <small>Each named placeholder becomes an input. Generated code requires a native runtime. Review the pack before applying.</small>
      {error&&<p role="alert">{error}</p>}
      <button className="btn">Review updated pack</button>
    </form>
  </details>;
}
