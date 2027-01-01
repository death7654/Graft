import {valid,type Table} from './dataLab';

export type Recipe={features:number[];target:number;seed:number;percent:number;task:'classification'|'regression';activation:'Relu'|'Linear';width:number;epochs:number};
function random(seed:number){
  let state=seed>>>0;
  return ()=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return state/4294967296;};
}
export function fitScaler(rows:(number|null)[][]){
  return rows[0].map((_,j)=>{
    let n=0,mean=0,m2=0;
    for(const row of rows){
      const x=row[j];if(x===null)continue;
      const diff=x-mean;mean+=diff/++n;m2+=diff*(x-mean);
    }
    if(!n)throw Error('A feature is missing from every training row.');
    return {mean,scale:Math.sqrt(m2/n)||1};
  });
}
export function preprocess(row:(number|null)[],scaler:ReturnType<typeof fitScaler>){
  return row.map((x,i)=>x===null?0:(x-scaler[i].mean)/scaler[i].scale);
}
export function metrics(actual:number[],pred:number[],classes:number){
  const n=actual.length;
  if(classes){
    const matrix=Array.from({length:classes},()=>Array<number>(classes).fill(0));
    actual.forEach((value,i)=>matrix[value][pred[i]]++);
    let correct=0,precision=0,recall=0;
    matrix.forEach((row,i)=>{
      correct+=row[i];
      precision+=row[i]/(matrix.reduce((s,r)=>s+r[i],0)||1);
      recall+=row[i]/(row.reduce((s,x)=>s+x,0)||1);
    });
    return {matrix,scores:{accuracy:correct/n,precision:precision/classes,recall:recall/classes}};
  }
  const mean=actual.reduce((a,b)=>a+b,0)/n;
  let abs=0,sq=0,total=0;
  actual.forEach((y,i)=>{abs+=Math.abs(y-pred[i]);sq+=(y-pred[i])**2;total+=(y-mean)**2;});
  return {scores:{MAE:abs/n,RMSE:Math.sqrt(sq/n),R2:total?1-sq/total:null}};
}
const best=(a:number[])=>a.indexOf(Math.max(...a));
export function experiment(table:Table,r:Recipe){
  const {seed,features,target,task,width,epochs,percent}=r;
  const classification=task==='classification';
  if(table.truncated)throw Error('Load the full dataset first.');
  if(![seed,width,epochs,percent].every(Number.isSafeInteger)||percent<10||percent>50||width<1||width>16||epochs<1||epochs>100)
    throw Error('Use an integer seed, 10–50% test rows, 1–16 hidden units and 1–100 epochs.');
  if(!features.length||features.length>32||new Set([...features,target]).size!==features.length+1||
    ![...features,target].every(i=>Number.isInteger(i)&&!!table.columns[i]))throw Error('Select 1–32 distinct features, excluding the target.');
  const ids=table.rows.flatMap((row,i)=>row[target]===null?[]:[i]);
  if(ids.length<5)throw Error('Provide at least five rows with target values.');
  const rng=random(seed);
  for(let i=ids.length-1;i>0;i--){const j=Math.floor(rng()*(i+1));[ids[i],ids[j]]=[ids[j],ids[i]];}
  const cut=ids.length-Math.max(1,Math.round(ids.length*percent/100));
  const labeled=ids.map(i=>table.rows[i][target]!);
  const labels=classification?[...new Set(labeled.slice(0,cut))]:[];
  const k=labels.length;
  if(classification&&(k<2||k>20))throw Error('Training needs 2–20 classes. Change the target or seed.');
  if(ids.length*epochs*width*(features.length+k+1)>25_000_000)throw Error('Reduce features, units, epochs or rows to fit the local training budget.');
  const raw=ids.map(i=>features.map(j=>{
    const x=table.rows[i][j];
    if(x===null)return null;
    if(!valid(x,'numeric'))throw Error('Non-numeric feature at row '+(i+1)+', column '+(j+1));
    return Number(x);
  }));
  const scaler=fitScaler(raw.slice(0,cut)),x=raw.map(row=>preprocess(row,scaler));
  const y=labeled.map(v=>{
    if(classification){
      const i=labels.indexOf(v);if(i<0)throw Error('A test class is absent from training. Try another seed.');return i;
    }
    if(!valid(v,'numeric'))throw Error('Regression needs a numeric target.');return Number(v);
  });
  const train=y.slice(0,cut),actual=y.slice(cut);
  const center=fitScaler(train.map(v=>[v]))[0];
  const count=labels.map(()=>0);
  const centers=labels.map(()=>features.map(()=>0));
  if(k)train.forEach((v,i)=>{count[v]++;x[i].forEach((z,j)=>centers[v][j]+=z);});
  centers.forEach((a,i)=>a.forEach((v,j)=>a[j]=v/count[i]));
  const test=x.slice(cut);
  const baseline=test.map(()=>k?best(count):center.mean);
  const slope=features.map(()=>0);
  if(!k)for(let pass=0;pass<epochs;pass++)train.forEach((v,i)=>{
    const error=x[i].reduce((s,z,j)=>s+z*slope[j],0)-(v-center.mean)/center.scale;
    x[i].forEach((z,j)=>slope[j]-=.01*Math.max(-5,Math.min(5,error*z)));
  });
  const simple=test.map(row=>k?best(centers.map(c=>-c.reduce((s,v,j)=>s+(v-row[j])**2,0))):
    center.mean+center.scale*row.reduce((s,z,j)=>s+z*slope[j],0));
  const weights=(n:number,m:number)=>Array.from({length:n},()=>Array.from({length:m+1},()=>rng()*.4-.2));
  const a=weights(width,features.length),b=weights(k||1,width);
  const dot=(w:number[],v:number[])=>v.reduce((s,z,j)=>s+z*w[j],w[v.length]);
  function forward(row:number[]){
    const hidden=a.map(w=>dot(w,row)).map(z=>r.activation==='Relu'?Math.max(0,z):z);
    let out=b.map(w=>dot(w,hidden));
    if(k){
      const max=Math.max(...out),p=out.map(z=>Math.exp(z-max)),sum=p.reduce((s,z)=>s+z,0);
      out=p.map(z=>z/sum);
    }
    if(!out.every(Number.isFinite))throw Error('Training diverged. Check feature ranges.');
    return {hidden,out};
  }
  function update(w:number[],v:number[],d:number){
    for(let j=0;j<w.length;j++)w[j]-=.01*Math.max(-5,Math.min(5,d*(v[j]??1)));
  }
  const losses:number[]=[];
  for(let epoch=0;epoch<epochs;epoch++){
    let loss=0;
    train.forEach((v,i)=>{
      const {hidden,out}=forward(x[i]);
      const delta=out.map((z,j)=>z-(k?Number(j===v):(v-center.mean)/center.scale));
      loss+=k?-Math.log(Math.max(1e-15,out[v])):delta[0]**2;
      hidden.forEach((z,j)=>{
        if(r.activation==='Linear'||z>0)update(a[j],x[i],delta.reduce((s,d,t)=>s+d*b[t][j],0));
      });
      b.forEach((w,j)=>update(w,hidden,delta[j]));
    });
    losses.push(loss/cut);
  }
  const predicted=test.map(row=>{const {out}=forward(row);return k?best(out):out[0]*center.scale+center.mean;});
  if(![...predicted,...simple,...losses,...actual].every(Number.isFinite))throw Error('Numeric overflow. Reduce the range of input values.');
  const models=[{name:k?'Majority':'Mean',pred:baseline},{name:k?'Nearest centroid':'Linear regression',pred:simple},{name:'Dense network',pred:predicted}]
    .map(({name,pred})=>({name,...metrics(actual,pred,k)}));
  return {train:cut,test:test.length,excluded:table.rows.length-ids.length,labels,models,scaler,losses,
    activation:{input:test[0],...forward(test[0])},rows:ids.slice(cut,cut+25).map((id,i)=>({id,actual:k?labels[actual[i]]:actual[i],prediction:k?labels[predicted[i]]:predicted[i]}))};
}
