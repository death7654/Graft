import {useEffect,useMemo,useRef,useState} from 'react';
import {analyzeComplexity} from '../../analysis/complexity';
import {experiment,inputSites} from '../../analysis/experiment';
import {compareGrowth,complete,profile,sweep,type Baseline,type Trial} from '../../analysis/performance';
import type {ExecutionStep,LanguageConfigJSON,Stmt} from '../../types';

type Props={
  program:Stmt[]; input:string; lang:LanguageConfigJSON; steps:ExecutionStep[];
  close:()=>void; seek:(i:number)=>void;
  baseline?:Baseline; pin?:(b?:Baseline)=>void;
};

function TraceProfile({steps,close,seek}:Props){
  const data=useMemo(()=>profile(steps),[steps]);
  if(!steps.length)return <p>Run the program to inspect its busiest blocks and peak memory.</p>;
  const jump=(i:number)=>{close();seek(i);};
  return <section>
    <h3>Current trace · {steps.length} steps</h3>
    <button onClick={()=>jump(data.peakAt)}>Peak memory · {data.peak} simulated slots at step {data.peakAt+1} ↗</button>
    <p>Select a block to replay its first visit. Bars show its share of recorded steps. A short trace may omit later work.</p>
    {data.blocks.slice(0,8).map(b=><button className="perf-hit" key={b.id} onClick={()=>jump(b.first)}>
      <meter min={0} max={steps.length} value={b.hits}/><strong>{b.hits}×</strong> <span>{b.label}</span>
    </button>)}
    {data.functions.length>0&&<table><thead><tr><th>Function</th><th>Calls seen</th><th>Own steps</th><th>Max depth</th></tr></thead>
      <tbody>{data.functions.map(f=><tr key={f.name}><td>{f.name}</td><td>{f.calls.size}</td><td>{f.own}</td><td>{f.depth}</td></tr>)}</tbody></table>}
  </section>;
}

function Measurements({rows,points,prior}:{rows:Trial[];points:number[];prior?:Trial[]}){
  const ok=rows.filter(complete);
  const max=Math.max(1,...points,...ok.map(r=>r.count),...(prior??[]).map(r=>r.count));
  const x=(n:number)=>30+105*Math.log2(n/rows[0].size);
  const y=(n:number)=>136-120*(n/max);
  function line(data:Trial[],values:number[],color:string,dash?:string){
    return <polyline fill="none" stroke={color} strokeDasharray={dash} strokeWidth="2.5"
      points={values.map((v,i)=>x(data[i].size)+','+y(v)).join(' ')}/>;
  }
  return <>
    {ok.length>=2&&<figure className="perf-chart">
      <svg viewBox="0 0 480 166" role="img" aria-label="Recorded and predicted steps by input size">
        {[16,76,136].map(h=><path key={h} d={'M30 '+h+'H450'} stroke="var(--line)"/>)}
        {prior&&line(prior,prior.map(r=>r.count),'currentColor','2 4')}
        {line(ok,ok.map(r=>r.count),'var(--acc)')}
        {line(ok,points,'currentColor','8 5')}
        {ok.map(r=><circle key={r.size} cx={x(r.size)} cy={y(r.count)} r="4" fill="var(--acc)"/>)}
        {rows.map(r=><text key={r.size} x={x(r.size)} y="156" textAnchor="middle" fontSize="12" fill="currentColor">{r.size}</text>)}
      </svg>
      <figcaption>Steps (0–{Math.ceil(max)}) by input size · Solid measured{points.length>0?' · Dashed predicted':''}{prior?' · Dotted baseline':''}</figcaption>
    </figure>}
    <div style={{overflowX:'auto'}}><table><thead><tr><th>Input</th><th>Steps</th><th>Predicted</th><th>Peak slots</th><th>Median</th><th>Last print</th>{prior&&<th>Δ steps</th>}</tr></thead>
      <tbody>{rows.map((r,i)=><tr key={r.size}><td>{r.size}</td><td>{r.count}{!complete(r)&&' *'}</td>
        <td>{points[ok.indexOf(r)]?.toFixed(1)??'—'}</td><td>{r.peak}</td><td>{complete(r)?r.ms.toFixed(2)+' ms':'—'}</td><td>{r.last??'—'}</td>
        {prior&&<td>{complete(r)?r.count-prior[i].count:'—'}{r.last!==prior[i].last&&' · print differs'}</td>}</tr>)}</tbody>
    </table></div>
    {rows.some(r=>!complete(r))&&<p role="alert">* Excluded from the fit. Trials reached 400 steps, skipped work or gave inconsistent results.</p>}
  </>;
}

export function Experiments(props:Props){
  const {program,input,lang,baseline,pin}=props;
  const sites=inputSites(program);
  const [site,change]=useState(sites[0]?.i);
  const [size,setSize]=useState(2);
  const [rows,store]=useState<Trial[]>([]);
  const [error,report]=useState('');
  const [busy,setBusy]=useState(false);
  const controller=useRef<AbortController|null>(null);
  const cost=useMemo(()=>analyzeComplexity(program,site),[program,site]);
  const selected=sites.find(s=>s.i===site);
  const key=JSON.stringify([lang.id,selected?.name,size,input]);
  const fit=compareGrowth(cost,rows);
  const prior=baseline?.key===key?baseline.rows:undefined;
  useEffect(()=>{
    store([]);report('');setBusy(false);
    return ()=>controller.current?.abort();
  },[program,site,input,lang,size]);
  async function run(){
    const job=new AbortController();
    controller.current=job;
    store([]);report('');setBusy(true);
    try{
      const tokens=input.split(/\s+/).filter(Boolean);
      await sweep(job.signal,n=>experiment(program,site,n,tokens,lang.collections,lang.id),size,
        row=>store(old=>[...old,row]));
    }catch(e){report(String(e));}
    finally{if(!job.signal.aborted)setBusy(false);}
  }
  return <>
    <h3>How does the work grow?</h3>
    {!selected?<p>Set a numeric input such as n = 4 at the top level and use it as a loop bound.</p>:<>
      <nav><select disabled={busy} aria-label="Experiment input" value={site} onChange={e=>change(+e.target.value)}>
        {sites.map(s=><option key={s.i} value={s.i}>{s.name} = {s.value}</option>)}</select>
        <label>Start <input disabled={busy} type="number" min={1} max={4096} value={size} onChange={e=>setSize(+e.target.value)}/></label>
        {busy?<button onClick={()=>{controller.current?.abort();setBusy(false);}}>Stop</button>:
          <button className="lab-action" disabled={!Number.isInteger(size)||size<1||size>4096} onClick={run}>Run five trials</button>}
        {pin&&<button disabled={busy||rows.length!==5||!rows.every(complete)} onClick={()=>pin({key,rows})}>Pin baseline</button>}
        {baseline&&<button onClick={()=>pin?.()}>Clear baseline</button>}
      </nav>
      <p>Varying {selected.name} · {cost.time} time · {cost.space} space. The model takes the costlier branch. Best and average cases depend on the data and its distribution.</p>
      <details><summary>Model assumptions and tuning</summary>
        {cost.loops.map(l=><p key={l.id}>{l.text}</p>)}
        <p>{cost.unknown?'Check loop progress, recursive arguments and external calls.':cost.exp?'Look for repeated recursive inputs. Cache reusable results and compare peak slots.':cost.degree>=2?'Check whether a lookup table can replace repeated scans. Compare the extra memory.':'Try moving repeated calculations outside the busiest loop.'}</p>
        <p>Each size runs three times on copies. Timings include simulation and snapshots. The first two complete sizes calibrate fixed overhead and scale. A close fit means at most 15% error on later sizes and cannot prove an asymptotic bound.</p>
      </details>
      {baseline&&<p>{prior?'Baseline pinned. Edit your algorithm and repeat with the same settings. Negative deltas mean fewer steps. Check output separately.':'Match the baseline language, variable name, start and standard input to compare.'}</p>}
      {error&&<p role="alert">{error}</p>}
      <div role="status">{busy?'Measuring '+rows.length+' of 5 sizes':rows.length?fit.message:''}</div>
      {!!rows.length&&<Measurements rows={rows} points={fit.points} prior={prior}/>}
    </>}
    <TraceProfile {...props}/>
  </>;
}
