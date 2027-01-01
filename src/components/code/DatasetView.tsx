import {useMemo,useState} from 'react';
import {previewDataset} from '../../services/dataset';

export function DatasetView({path,text,save}:{path:string;text:string;save:(value:string,typing:boolean)=>unknown}){
  const [raw,setRaw]=useState(false);
  const [header,setHeader]=useState(true);
  const [sep,setSep]=useState(/\.tsv$/i.test(path)?'\t':',');
  const [query,search]=useState('');
  const [page,go]=useState(0);
  const result=useMemo(()=>{
    if(raw)return;
    try{return previewDataset(path,text,header,sep);}
    catch(e){return e instanceof Error?e.message:String(e);}
  },[raw,path,text,header,sep]);
  const data=typeof result==='object'?result:undefined;
  const rows=useMemo(()=>{
    const q=query.trim().toLowerCase();
    return data?.rows.filter(row=>!q||row.some(v=>v?.toLowerCase().includes(q)))??[];
  },[data,query]);
  return <div className="source-regions">
    <div className="region-tools">
      <button className="btn" onClick={()=>{setRaw(!raw);go(0);}}>{raw?'Table':'Edit text'}</button>
      {!raw&&!/\.arff$/i.test(path)&&<>
        <label><input type="checkbox" checked={header} onChange={e=>{setHeader(e.target.checked);go(0);}}/> First row as headers</label>
        <select aria-label="Delimiter" value={sep} onChange={e=>{setSep(e.target.value);go(0);}}>
          <option value=",">Comma</option><option value={';'}>Semicolon</option><option value={'\t'}>Tab</option><option value="|">Pipe</option>
        </select>
      </>}
    </div>
    {raw?<textarea className="text-source" aria-label="Edit dataset" spellCheck={false} value={text} onChange={e=>save(e.target.value,true)}/>:
      data?<>
        <small>{data.relation&&data.relation.slice(0,120)+' · '}{data.columns.length} columns · {data.rows.length} rows{data.truncated?' shown (limited preview)':''} · {data.rows.reduce((n,r)=>n+r.filter(v=>v===null).length,0)} missing</small>
        <div className="region-tools">
          <input aria-label="Search dataset preview" placeholder="Search preview" value={query} onChange={e=>{search(e.target.value);go(0);}}/>
          <button className="btn" disabled={!page} onClick={()=>go(page-1)}>Previous</button>
          <small>{rows.length?page*25+1:0}–{Math.min(rows.length,page*25+25)} of {rows.length}</small>
          <button className="btn" disabled={page*25+25>=rows.length} onClick={()=>go(page+1)}>Next</button>
        </div>
        <div className="region-list dataset-scroll" tabIndex={0}><table aria-label={path}>
          <thead><tr>{data.columns.map((c,i)=><th key={i}>{c.name.slice(0,120)}<br/><small>{c.type.slice(0,120)}</small></th>)}</tr></thead>
          <tbody>{rows.slice(page*25,page*25+25).map((r,i)=><tr key={i}>{r.map((v,j)=><td key={j}>{v===null?<small>Missing</small>:v.length>500?v.slice(0,500)+'…':v}</td>)}</tr>)}</tbody>
        </table></div>
      </>:<p role="alert">{result as string} Use Edit text to review the file.</p>}
  </div>;
}
