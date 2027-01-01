import {useMemo,useState} from 'react';
import type {CustomBlockDef,LanguageConfigJSON} from '../../types';
import './packBrowser.css';

export function supportOf(block:CustomBlockDef){
  if(block.nativeOnly||block.dynamic)return 'Native only';
  if(block.sim||block.import)return 'Simulator declared';
  return 'Unclassified';
}
const filters=['All','Simulator declared','Native only','Unclassified'] as const;
export function PackBrowser({pack}:{pack:LanguageConfigJSON}){
  const [filter,choose]=useState<typeof filters[number]>('All');
  const [query,search]=useState('');
  const [limit,more]=useState(25);
  const blocks=pack.customBlocks??[];
  const matches=useMemo(()=>{
    const words=query.trim().toLowerCase().split(/\s+/);
    return blocks.filter(b=>{
      if(filter!=='All'&&supportOf(b)!==filter)return false;
      const text=[b.id,b.message,b.category,b.tooltip,b.code.open].join(' ').toLowerCase();
      return words.every(word=>text.includes(word));
    });
  },[blocks,query,filter]);
  if(!blocks.length)return <p>No custom blocks in this pack. Use the standard toolbox or create a block below.</p>;
  return <details className="pack-browser">
    <summary>{blocks.length} custom blocks</summary>
    <p>Simulator support comes from the pack definition. Native blocks need a local toolchain. Unclassified blocks have no declared execution mapping.</p>
    <input type="search" value={query} placeholder="Search custom blocks" aria-label="Search custom blocks"
      onChange={e=>{search(e.target.value);more(25);}}/>
    <select aria-label="Execution support" value={filter} onChange={e=>{
      choose(filters.find(f=>f===e.target.value)??'All');more(25);
    }}>
      {filters.map(f=><option key={f} value={f}>{f} ({f==='All'?blocks.length:blocks.filter(b=>supportOf(b)===f).length})</option>)}
    </select>
    <small role="status">{matches.length} matching blocks</small>
    {matches.slice(0,limit).map(b=><details key={b.id}>
      <summary>{b.message}</summary>
      <small>{supportOf(b)} · {b.shape}</small>
      {b.tooltip&&<p>{b.tooltip}</p>}
      <pre>{[b.code.open,b.code.close].filter(Boolean).join('\n')}</pre>
      {b.lesson&&<><strong>{b.lesson.title}</strong><pre>{b.lesson.source}</pre><p>{b.lesson.explanation}</p></>}
    </details>)}
    {limit<matches.length&&<button className="btn" onClick={()=>more(n=>n+25)}>Show more blocks</button>}
  </details>;
}
