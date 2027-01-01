import {previewDataset} from './dataset';

export type Table=ReturnType<typeof previewDataset>;
export const operations=['Select column','Filter contains','Sort ascending','Sort descending','Group and count','Multiply','Trim spaces','Drop missing','Normalize'] as const;
export type Operation=typeof operations[number];
export const numeric=(type:string)=>/^(numeric|real|integer)$/i.test(type);
export function valid(value:string|null,type:string){
  if(value===null)return true;
  if(numeric(type))return !!value.trim()&&Number.isFinite(Number(value))&&(!/^integer$/i.test(type)||Number.isInteger(Number(value)));
  if(type==='date')return /^\d{4}-\d\d-\d\d$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().startsWith(value);
  return true;
}
export function statistics(data:Table,col:number){
  const numbers:number[]=[],freq=new Map<string,number>();
  let missing=0,invalid=0,mean=0,sumSquares=0;
  const type=data.columns[col].type;
  for(const row of data.rows){
    const x=row[col];
    if(x===null){missing++;continue;}
    freq.set(x,(freq.get(x)??0)+1);
    if(!valid(x,type)){invalid++;continue;}
    if(!numeric(type))continue;
    const n=Number(x);
    numbers.push(n);
    const delta=n-mean;
    mean+=delta/numbers.length;
    sumSquares+=delta*(n-mean);
  }
  // Keep only the top twenty entries instead of sorting all distinct labels.
  const frequencies:[string,number][]=[];
  for(const entry of freq){
    if(frequencies.length===20&&entry[1]<=frequencies[19][1])continue;
    let i=frequencies.length;
    while(i&&frequencies[i-1][1]<entry[1])i--;
    frequencies.splice(i,0,entry);
    if(frequencies.length>20)frequencies.pop();
  }
  numbers.sort((a,b)=>a-b);
  const n=numbers.length;
  return {count:data.rows.length,missing,invalid,distinct:freq.size,
    metrics:n?{min:numbers[0],max:numbers[n-1],mean,median:numbers[(n-1)>>1]/2+numbers[n>>1]/2,
      range:numbers[n-1]-numbers[0],deviation:Math.sqrt(sumSquares/n)}:undefined,
    frequencies};
}

export function transform(data:Table,col:number,op:Operation,arg:string){
  if(data.truncated)throw Error('Load all rows before editing.');
  let {rows,columns}=data;
  const key=columns[col];
  const number=numeric(key.type);
  if(op==='Select column'){columns=[key];rows=rows.map(r=>[r[col]]);}
  else if(op==='Group and count'){
    const groups=new Map<string|null,number>();
    for(const r of rows)groups.set(r[col],(groups.get(r[col])??0)+1);
    rows=[...groups].map(([name,count])=>[name,String(count)]);
    columns=[key,{name:key.name==='Count'?'Frequency':'Count',type:'integer'}];
  }else if(op==='Filter contains')rows=rows.filter(r=>r[col]?.toLowerCase().includes(arg.toLowerCase()));
  else if(op==='Drop missing')rows=rows.filter(r=>r[col]!==null);
  else if(op==='Sort ascending'||op==='Sort descending'){
    if(number&&rows.some(r=>!valid(r[col],key.type)))throw Error('Correct invalid numbers before sorting.');
    const sign=op==='Sort ascending'?1:-1;
    rows=rows.slice().sort((a,b)=>{
      const x=a[col],y=b[col];
      return x===null?Number(y!==null):y===null?-1:sign*(number?Number(x)-Number(y):x.localeCompare(y));
    });
  }else{
    let min=Infinity,max=-Infinity;
    if(op!=='Trim spaces'){
      if(!number)throw Error('Choose a numeric column.');
      if(op==='Multiply'&&!valid(arg,'numeric'))throw Error('Enter a finite multiplier.');
      for(const row of rows){
        const v=row[col];if(v===null)continue;
        if(!valid(v,key.type))throw Error('Correct invalid numbers first.');
        min=Math.min(min,+v);max=Math.max(max,+v);
      }
      columns=columns.map((c,i)=>i===col?{...c,type:'numeric'}:c);
    }
    rows=rows.map(r=>{
      const x=r[col];if(x===null)return r;
      const next=op==='Trim spaces'?x.trim():String(op==='Multiply'?Number(x)*Number(arg):max===min?0:(Number(x)-min)/(max-min));
      if(!valid(next,columns[col].type))throw Error('Result outside the column type.');
      const row=r.slice();row[col]=next;return row;
    });
  }
  return compare(data,{...data,rows,columns});
}
function compare(data:Table,table:Table){
  const {rows}=table;
  let changed=Math.abs(data.rows.length-rows.length);
  const examples:string[]=[];
  for(let i=0;i<Math.max(data.rows.length,rows.length);i++){
    const a=data.rows[i],b=rows[i];
    if(a&&b&&a.length===b.length&&a.every((v,j)=>v===b[j]))continue;
    if(a&&b)changed++;
    if(examples.length<4)examples.push('Row '+(i+1)+'  '+JSON.stringify(a??null).slice(0,120)+' → '+JSON.stringify(b??null).slice(0,120));
  }
  return {table,changed,examples};
}

export function csv(data:Table){
  if(data.truncated)throw Error('Cannot export a partial table.');
  const quote=(x:string|null)=>x===null?'':'"'+x.replace(/"/g,'""')+'"';
  return [data.columns.map(c=>quote(c.name)).join(','),...data.rows.map(r=>r.map(quote).join(','))].join('\r\n')+'\r\n';
}
export type Instruction={op:Operation;col:number;arg:string};
export function pipeline(data:Table,steps:Instruction[]){
  let next=data;
  for(const [i,{op,col,arg}] of steps.entries()){
    if(!next.columns[col])throw Error('Step '+(i+1)+' refers to a missing column.');
    next=transform(next,col,op,arg).table;
  }
  return compare(data,next);
}
export type Job={kind:'pipeline';table:Table;steps:Instruction[]}|{kind:'load';path:string;text:string;header:boolean;sep:string}|
  {kind:'stats';table:Table;col:number}|{kind:'transform';table:Table;col:number;op:Operation;arg:string};
export function compute(job:Job){
  if(job.kind==='pipeline')return pipeline(job.table,job.steps);
  if(job.kind==='load')return previewDataset(job.path,job.text,job.header,job.sep,true);
  if(job.kind==='stats')return statistics(job.table,job.col);
  return transform(job.table,job.col,job.op,job.arg);
}
