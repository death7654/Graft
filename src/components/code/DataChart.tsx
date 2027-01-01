import {useMemo,useRef,useState} from 'react';
import {chartPoints} from '../../services/chartPoints';
import {numeric,type Table} from '../../services/dataLab';

export function downloadCopy(name:string,text:string,type:string){
  const url=URL.createObjectURL(new Blob([text],{type}));
  const a=document.createElement('a');a.href=url;a.download=name;a.click();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}
export function DataChart({table,rows}:{table:Table;rows:Table['rows']}){
  const [mode,setMode]=useState('Bar');
  const [x,setX]=useState(0);
  const [y,setY]=useState(Math.max(0,table.columns.findIndex(c=>numeric(c.type))));
  const [selected,pick]=useState(0);
  const svg=useRef<SVGSVGElement>(null);
  const hist=mode==='Histogram',scatter=mode==='Scatter';
  const options=table.columns.map((c,i)=><option key={i} value={i}>{c.name}</option>);
  const points=useMemo(()=>chartPoints(rows,x,y,mode),[rows,x,y,mode]);
  const xs=points.map(p=>p.x),ys=points.map(p=>p.y);
  const min=Math.min(0,...ys),max=Math.max(0,...ys),left=Math.min(...xs),right=Math.max(...xs);
  function ratio(value:number,low:number,high:number){
    if(high===low)return .5;
    if(!Number.isFinite(high-low))return (value/2-low/2)/(high/2-low/2);
    return (value-low)/(high-low);
  }
  const px=(v:number)=>85+465*ratio(v,left,right);
  const py=(v:number)=>210-180*ratio(v,min,max);
  const title=(hist?'Frequency by '+table.columns[y].name:table.columns[y].name+' by '+table.columns[x].name);
  return <section>
    <div className="region-tools">
      <select aria-label="Chart type" value={mode} onChange={e=>{pick(0);setMode(e.target.value);}}>{['Bar','Line','Scatter','Histogram'].map(m=><option key={m}>{m}</option>)}</select>
      {!hist&&<label>X <select value={x} onChange={e=>setX(+e.target.value)}>{options}</select></label>}
      <label>{hist?'Values':'Y'} <select value={y} onChange={e=>setY(+e.target.value)}>{options}</select></label>
      <button className="btn" disabled={!points.length} onClick={()=>{if(svg.current)downloadCopy('graft-chart.svg',new XMLSerializer().serializeToString(svg.current),'image/svg+xml');}}>Export SVG</button>
    </div>
    {points.length?<>
      <small>{hist?'All matching numeric values':'First 80 matching numeric points'} · {table.truncated?'Limited preview':'Full table'}</small>
      <svg ref={svg} viewBox="0 0 640 255" role="img" aria-label={title} style={{width:'100%',maxHeight:320}} fontSize="12" fill="#253e44">
        <rect width="640" height="255" rx="12" fill="#f4f8f6"/>
        <text x="320" y="18" textAnchor="middle">{title.slice(0,72)}</text>
        <path d={'M65 30 V210 M65 '+py(0)+' H590'} fill="none" stroke="#819996"/>
        <text x="6" y="38">{Number(max.toPrecision(3))}</text><text x="6" y="210">{Number(min.toPrecision(3))}</text>
        {mode==='Line'&&<polyline points={points.map(p=>px(p.x)+','+py(p.y)).join(' ')} stroke="#17766d" fill="none" strokeWidth="2"/>}
        {points.map((p,i)=><g key={i} onClick={()=>pick(i)} fill={selected===i?'#b54c28':'#17766d'}>
          <title>{p.label+' · '+p.y}</title>
          {hist||mode==='Bar'?<rect x={px(p.x)-Math.min(18,200/points.length)} width={Math.min(36,400/points.length)} y={Math.min(py(0),py(p.y))} height={Math.max(1,Math.abs(py(0)-py(p.y)))}/>:<circle cx={px(p.x)} cy={py(p.y)} r="5"/>}
          {!scatter&&i%Math.ceil(points.length/5)===0&&<text x={px(p.x)} y="234" textAnchor="middle">{p.label.slice(0,12)}</text>}
        </g>)}
        {scatter&&<><text x="75" y="234">{left}</text><text x="560" textAnchor="end" y="234">{right}</text></>}
      </svg>
      {points[selected]&&<output>{points[selected].label} · {points[selected].y}</output>}
      <details><summary>Chart data</summary><table><thead><tr><th>{table.columns[hist?y:x].name}</th><th>{hist?'Frequency':table.columns[y].name}</th></tr></thead>
      <tbody>{points.map((p,i)=><tr key={i}><td><button className="btn" onClick={()=>pick(i)}>{p.label}</button></td><td>{p.y}</td></tr>)}</tbody></table></details>
    </>:<p>Choose numeric values{scatter?' on both axes':''} or adjust the filter.</p>}
  </section>;
}
