import {ModelLab} from './ModelLab';
import {DataBlocks} from './DataBlocks';
import {useEffect,useMemo,useRef,useState} from 'react';
import {operations,valid,type Job,type Operation,type Table,statistics,transform,csv} from '../../services/dataLab';
import {DataChart,downloadCopy} from './DataChart';
import './dataLab.css';

type Draft={data:Table;history:Table[];header:boolean;sep:string;text:string};
const copies=new WeakMap<object,Draft>();
type Props={owner?:object;initial:Table;path:string;text:string;header:boolean;sep:string};
type Plan=ReturnType<typeof transform>;
type Stats=ReturnType<typeof statistics>;
export function DataWorkbench({initial,path,text,header,sep,owner}:Props){
  const copy=owner?copies.get(owner):undefined;
  const restore=copy?.text===text&&copy.header===header&&copy.sep===sep?copy:undefined;
  const [data,set]=useState(restore?.data??initial);
  const [history,remember]=useState<Table[]>(restore?.history??[]);
  useEffect(()=>{
    if(!owner)return;
    if(history.length)copies.set(owner,{data,history,header,sep,text});
    else if(restore)copies.delete(owner);
  },[owner,data,history,header,sep,text]);
  const [panel,open]=useState('Sheet');
  const [col,choose]=useState(0);
  const [op,operation]=useState<Operation>('Filter contains');
  const [arg,argument]=useState('');
  const [query,search]=useState('');
  const [top,scroll]=useState(0);
  const viewport=useRef<HTMLDivElement>(null);
  const [cell,edit]=useState<{i:number;j:number;value:string;missing:boolean}>();
  const [stats,report]=useState<Stats>();
  const [plan,preview]=useState<Plan>();
  const [error,warn]=useState('');
  const [busy,status]=useState('');
  const worker=useRef<Worker|null>(null);
  useEffect(()=>()=>worker.current?.terminate(),[]);
  const cancel=()=>{worker.current?.terminate();worker.current=null;status('');};
  const reset=()=>{cancel();warn('');report(undefined);preview(undefined);edit(undefined);};
  const home=()=>{scroll(0);if(viewport.current)viewport.current.scrollTop=0;};
  const replace=(next:Table)=>{
    reset();set(next);choose(Math.min(col,next.columns.length-1));home();search('');
  };
  const commit=(next:Table)=>{
    const limit=Math.max(1,Math.min(30,Math.floor(3000000/Math.max(1,data.columns.length*data.rows.length))));
    remember([...history,data].slice(-limit));replace(next);
  };
  function run(job:Job){
    reset();status(job.kind==='load'?'Loading all rows':job.kind==='stats'?'Calculating statistics':'Preparing preview');
    try{
      const w=new Worker(new URL('../../services/dataLab.worker.ts',import.meta.url),{type:'module'});
      worker.current=w;
      w.onerror=()=>{if(worker.current===w){cancel();warn('Data worker failed. Retry with a smaller file.');}};
      w.onmessage=({data:reply})=>{
        if(worker.current!==w)return;
        cancel();
        if(reply.error)warn(reply.error);
        else if(job.kind==='load')replace(reply.result);
        else if(job.kind==='stats')report(reply.result);
        else preview(reply.result);
      };
      if(job.kind==='stats'){
        // The worker only needs this column. Do not clone the entire table.
        w.postMessage({...job,col:0,table:{...data,columns:[data.columns[col]],rows:data.rows.map(r=>[r[col]])}});
      }else w.postMessage(job);
    }catch(e){cancel();warn(String(e));}
  }
  const rows=useMemo(()=>{
    const q=query.trim().toLowerCase();
    return data.rows.map((_,i)=>i).filter(i=>!q||data.rows[i].some(v=>v?.toLowerCase().includes(q)));
  },[data,query]);
  const filtered=useMemo(()=>panel==='Charts'?rows.map(i=>data.rows[i]):[],[rows,data,panel]);
  const first=Math.max(0,Math.floor(top/38)-4),end=Math.min(rows.length,first+32);
  const column=data.columns[col];
  const invalid=useMemo(()=>data.rows.filter(r=>!valid(r[col],column.type)).length,[data,col,column]);
  const locked=data.truncated||!!busy;
  const needsArg=op==='Multiply'||op==='Filter contains';
  return <div className="data-lab">
    <div className="region-tools">
      {['Sheet','Statistics','Data blocks','Charts','Models'].map(name=><button className="btn" key={name} aria-pressed={panel===name}
        onClick={()=>{reset();open(name);home();}}>{name}</button>)}
      <button className="btn" disabled={!history.length||!!busy} onClick={()=>{replace(history[history.length-1]);remember(history.slice(0,-1));}}>Undo</button>
      <button className="btn" disabled={locked} onClick={()=>downloadCopy(path.split(/[\\/]/).pop()!.replace(/\.[^.]+$/,'')+'-edited.csv',csv(data),'text/csv;charset=utf-8')}>Export CSV copy</button>
    </div>
    <small>{data.relation} · {data.rows.length} rows · {data.columns.length} columns · {data.truncated?'Limited preview':'Full table'} · {history.length?'Working copy only. Export before changing file settings or closing the project.':'Edits stay in this view until exported.'}</small>
    {data.truncated&&<button className="btn" disabled={!!busy} onClick={()=>run({kind:'load',path,text,header,sep})}>Load all rows to edit</button>}
    {busy&&<div role="status">{busy}… <button className="btn" onClick={cancel}>Cancel</button></div>}
    {error&&<p role="alert">{error}</p>}
    {(panel==='Sheet'||panel==='Charts')&&<label>Filter visible rows <input value={query} placeholder="Search all columns" onChange={e=>{search(e.target.value);home();}}/> {rows.length} matches</label>}
    {panel!=='Charts'&&panel!=='Models'&&<div className="region-tools">
      <label>Column <select value={col} onChange={e=>{reset();choose(+e.target.value);}}>{data.columns.map((c,i)=><option key={i} value={i}>{c.name}</option>)}</select></label>
      <select disabled={locked} aria-label="Column type" value={column.type} onChange={e=>commit({...data,columns:data.columns.map((c,i)=>i===col?{...c,type:e.target.value}:c)})}>
        {[...new Set([column.type,'text','numeric','integer','date'])].map(t=><option key={t}>{t}</option>)}
      </select>
      {invalid>0&&<strong>{invalid} invalid values</strong>}
    </div>}
    {panel==='Sheet'&&<>
      {cell&&<form className="region-tools" onSubmit={event=>{
        event.preventDefault();
        const value=cell.missing?null:cell.value;
        if(!valid(value,data.columns[cell.j].type)){warn('Enter a valid '+data.columns[cell.j].type+' value. Dates use YYYY-MM-DD.');return;}
        const next=data.rows.slice();next[cell.i]=next[cell.i].slice();next[cell.i][cell.j]=value;
        remember([...history,data].slice(-Math.max(1,Math.min(20,Math.floor(3000000/Math.max(1,data.rows.length))))));set({...data,rows:next});reset();if(query)home();
      }}>
        <label>Row {cell.i+1} · {data.columns[cell.j].name}<textarea autoFocus disabled={cell.missing} value={cell.value} onChange={e=>edit({...cell,value:e.target.value})}/></label>
        <label><input type="checkbox" checked={cell.missing} onChange={e=>edit({...cell,missing:e.target.checked})}/> Missing</label>
        <button className="btn">Save cell</button><button type="button" className="btn" onClick={reset}>Cancel</button>
      </form>}
      <div ref={viewport} className="dataset-scroll data-grid" onScroll={e=>scroll(e.currentTarget.scrollTop)}>
        <table aria-label={path} aria-rowcount={rows.length+1}><thead><tr><th>#</th>{data.columns.map((c,i)=><th key={i}>{c.name}</th>)}</tr></thead>
        <tbody>
          <tr aria-hidden="true"><td colSpan={data.columns.length+1} style={{height:first*38}}/></tr>
          {rows.slice(first,end).map((i,k)=><tr key={i} aria-rowindex={first+k+2}><td>{i+1}</td>{data.rows[i].map((v,j)=><td key={j}>
            <button disabled={locked} aria-invalid={!valid(v,data.columns[j].type)} title={v??'Missing'} onClick={()=>{warn('');choose(j);edit({i,j,value:v??'',missing:v===null});}}>{v??'Missing'}</button>
          </td>)}</tr>)}
          <tr aria-hidden="true"><td colSpan={data.columns.length+1} style={{height:(rows.length-end)*38}}/></tr>
        </tbody></table>
      </div>
    </>}
    {panel==='Statistics'&&<>
      <button className="btn" disabled={!!busy} onClick={()=>run({kind:'stats',table:data,col})}>Analyze {data.truncated?'preview':'all rows'}</button>
      {stats&&<><p>{stats.count} rows · {stats.missing} missing · {stats.invalid} invalid · {stats.distinct} distinct</p>
        {stats.metrics&&<p>{Object.entries(stats.metrics).map(([k,v])=>k+' '+Number(v.toPrecision(6))).join(' · ')} (population deviation)</p>}
        <table><caption>Most frequent values · top 20</caption><tbody>{stats.frequencies.map(([v,n])=><tr key={v}><th>{v||'(empty string)'}</th><td>{n}</td></tr>)}</tbody></table>
      </>}
    </>}
    {panel==='Data blocks'&&<>
      <p>Choose an operation on the entire table. Applying a block clears the display filter.</p>
      <div className="region-tools">{operations.map(o=><button className="btn" key={o} aria-pressed={op===o} onClick={()=>{reset();operation(o);argument('');}}>{o}</button>)}</div>
      {needsArg&&<label>{op==='Multiply'?'Factor':'Contains'} <input value={arg} onChange={e=>{reset();argument(e.target.value);}}/></label>}
      <button className="btn" disabled={locked||needsArg&&!arg} onClick={()=>run({kind:'transform',op,arg,table:data,col})}>Preview {op}</button>
      <DataBlocks onEdit={reset} disabled={locked} run={steps=>run({kind:"pipeline",table:data,steps})}/>
      {plan&&<><p>{plan.changed} row positions changed · {plan.table.rows.length} rows remaining</p>
        {plan.examples.map(line=><div key={line}>{line}</div>)}
        <button className="btn" onClick={()=>{commit(plan.table);open('Sheet');}}>Apply to working copy</button>
        <button className="btn" onClick={reset}>Discard</button></>}
    </>}
    {panel==='Models'&&!data.truncated&&<ModelLab table={data} /> }
    {panel==='Charts'&&<DataChart table={data} rows={filtered}/>}
  </div>;
}
