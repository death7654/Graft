import {valid,type Table} from './dataLab';
export function chartPoints(rows:Table['rows'],x:number,y:number,mode:string){
    const scatter=mode==='Scatter',hist=mode==='Histogram';
    const values=rows.filter(r=>r[y]!==null&&valid(r[y],'numeric')&&(!scatter||r[x]!==null&&valid(r[x],'numeric')));
    if(!hist)return values.slice(0,80).map((r,i)=>({label:r[x]??'Missing',x:scatter?Number(r[x]):i,y:Number(r[y])}));
    if(!values.length)return [];
    let lo=Infinity,hi=-Infinity;
    for(const r of values){lo=Math.min(lo,Number(r[y]));hi=Math.max(hi,Number(r[y]));}
    const bins=hi===lo?1:10,width=(hi-lo)/bins;
    if(!Number.isFinite(width)||bins>1&&width===0)return [];
    const result=Array.from({length:bins},(_,i)=>({x:i,y:0,label:Number((lo+i*width).toPrecision(4))+'–'+Number((lo+(i+1)*width).toPrecision(4))}));
    for(const r of values)result[width?Math.min(bins-1,Math.floor((Number(r[y])-lo)/width)):0].y++;
    return result;
}
