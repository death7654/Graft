import {DataWorkbench} from './DataWorkbench';
import {useMemo,useState} from 'react';
import {previewDataset} from '../../services/dataset';

export function DatasetView({path,text,save,owner}:{owner?:object;path:string;text:string;save:(value:string,typing:boolean)=>unknown}){
  const [raw,setRaw]=useState(false);
  const [header,setHeader]=useState(true);
  const [sep,setSep]=useState(/\.tsv$/i.test(path)?'\t':',');
  const result=useMemo(()=>{
    if(raw)return;
    try{return previewDataset(path,text,header,sep);}
    catch(e){return e instanceof Error?e.message:String(e);}
  },[raw,path,text,header,sep]);
  const data=typeof result==='object'?result:undefined;
  return <div className="source-regions">
    <div className="region-tools">
      <button className="btn" onClick={()=>{setRaw(!raw);}}>{raw?'Table':'Edit text'}</button>
      {!raw&&!/\.arff$/i.test(path)&&<>
        <label><input type="checkbox" checked={header} onChange={e=>{setHeader(e.target.checked);}}/> First row as headers</label>
        <select aria-label="Delimiter" value={sep} onChange={e=>{setSep(e.target.value);}}>
          <option value=",">Comma</option><option value={';'}>Semicolon</option><option value={'\t'}>Tab</option><option value="|">Pipe</option>
        </select>
      </>}
    </div>
    {raw?<textarea className="text-source" aria-label="Edit dataset" spellCheck={false} value={text} onChange={e=>save(e.target.value,true)}/>:
      data?<DataWorkbench owner={owner} key={JSON.stringify([header,sep])} initial={data} path={path} text={text} header={header} sep={sep}/>:<p role="alert">{result as string} Use Edit text to review the file.</p>}
  </div>;
}
