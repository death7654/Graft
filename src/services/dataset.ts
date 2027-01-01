export const isDataset=(path:string)=>/\.(csv|tsv|arff)$/i.test(path);
type Field={value:string;quoted:boolean};
type Column={name:string;type:string;fallback?:string};
const width=256;

// CSV uses doubled quotes. ARFF also allows single quotes and backslash escapes.
function* records(text:string,sep:string,arff=false,cut=false):Generator<Field[],undefined>{
  let fields:Field[]=[],value='',quote='',quoted=false,closed=false,single=false;
  function push(){
    if(fields.length>=width)throw Error('Table preview supports up to '+width+' columns.');
    fields.push({value:arff&&!quoted?value.trim():value,quoted});
    value='';quoted=closed=false;
  }
  for(let i=0;i<=text.length;i++){
    if(i===text.length&&cut)return;
    const c=text[i]??'\n';
    if(quote){
      if(i===text.length)throw Error('Unclosed quoted field.');
      if(c===quote){
        if(text[i+1]===quote){value+=quote;i++;}
        else{quote='';closed=true;}
      }else if(arff&&c==='\\'&&i+1<text.length)value+=text[++i];
      else value+=c;
    }else if(c===sep)push();
    else if(c==='\n'||c==='\r'){
      if(fields.length||value||quoted||single&&i<text.length){push();single=!arff&&fields.length===1;yield fields;fields=[];}
      if(c==='\r'&&text[i+1]==='\n')i++;
    }else if(!closed&&(c==='"'||arff&&c==="'")&&(!value||arff&&!value.trim())){
      quoted=true;quote=c;value='';
    }else if(!closed)value+=c;
    else if(!/\s/.test(c))throw Error('Unexpected text after a quoted field.');
  }
}

function arffLine(line:string){
  let quote='';
  for(let i=0;i<line.length;i++){
    const c=line[i];
    if(quote){if(c==='\\')i++;else if(c===quote)quote='';}
    else if(c==='"'||c==="'")quote=c;
    else if(c==='%')return line.slice(0,i).trim();
  }
  return line.trim();
}

export function previewDataset(path:string,source:string,header=true,delimiter?:string,full=false){
  const arff=/\.arff$/i.test(path);
  const limit=full?Infinity:500;
  const max=full?source.length:2_000_000;
  const cut=source.length>max;
  const text=source.slice(0,max).replace(/^\uFEFF/,'');
  const columns:Column[]=[],rows:(string|null)[][]=[];
  let relation='',truncated=cut;
  function add(fields:Field[]){
    if(fields.length!==columns.length)throw Error('Row '+(rows.length+1)+' has '+fields.length+' fields. Expected '+columns.length+'.');
    if(full&&(rows.length+1)*columns.length>3_000_000)throw Error("Full tables support up to three million cells.");
    rows.push(fields.map(f=>arff?(!f.quoted&&f.value==='?'?null:f.value):f.quoted?f.value:f.value||null));
  }
  if(!arff){
    const sep=delimiter??(/\.tsv$/i.test(path)?'\t':',');
    for(const record of records(text,sep,false,cut)){
      if(!columns.length){
        record.forEach((f,i)=>columns.push({name:header&&f.value?f.value:'Column '+(i+1),type:''}));
        if(header)continue;
      }
      if(rows.length===limit){truncated=true;break;}
      add(record);
    }
    columns.forEach((col,i)=>{
      const values=rows.map(r=>r[i]).filter(v=>v!==null);
      col.type=values.length&&values.every(v=>v.trim()&&Number.isFinite(Number(v)))?'numeric':'text';
    });
  }else{
    let data=false;
    for(const match of text.matchAll(/[^\r\n]+/g)){
      if(cut&&match.index+match[0].length===max)break;
      const line=arffLine(match[0]);
      if(!line)continue;
      if(!data){
        if(/^@relation\s/i.test(line)){relation=line.slice(9).trim().replace(/^(['"])(.*)\1$/,'$2');continue;}
        if(/^@data$/i.test(line)&&columns.length){data=true;continue;}
        const attr=line.match(/^@attribute\s+(?:"([^"]+)"|'([^']+)'|(\S+))\s+(.+)$/i);
        if(!attr)throw Error('Expected @attribute declarations followed by @data.');
        if(columns.length>=width)throw Error('Too many attributes for table preview.');
        const type=attr[4].trim();
        let fallback:string|undefined;
        if(/^(numeric|integer|real)$/i.test(type))fallback='0';
        else if(type.startsWith('{')&&type.endsWith('}')){
          fallback=records(type.slice(1,-1),',',true).next().value?.[0]?.value;
        }else if(!/^(string|date\b.*)$/i.test(type))throw Error('Unsupported ARFF attribute type: '+type.slice(0,60));
        columns.push({name:attr[1]??attr[2]??attr[3],type,fallback});
        continue;
      }
      if(rows.length===limit){truncated=true;break;}
      const sparse=line.startsWith('{');
      if(sparse&&!line.endsWith('}'))throw Error('Invalid sparse row.');
      if(!sparse){add(records(line,',',true).next().value??[]);continue;}
      const fields=columns.map(col=>({value:col.fallback??'',quoted:true}));
      const seen=new Set<number>();
      let previous=-1;
      for(const item of arffLineParts(line.slice(1,-1))){
        const pair=item.trim().match(/^(\d+)\s+(.+)$/);
        const idx=Number(pair?.[1]);
        if(!pair||idx<=previous||idx>=fields.length)throw Error('Invalid sparse attribute index.');
        previous=idx;seen.add(idx);
        const field=records(pair[2],',',true).next().value;
        if(!field||field.length!==1)throw Error('Invalid sparse value.');
        fields[idx]=field[0];
      }
      if(columns.some((col,i)=>col.fallback===undefined&&!seen.has(i)))throw Error('Sparse string and date values must be explicit for preview.');
      add(fields);
    }
    if(!data)throw Error('Missing ARFF @data section.');
  }
  if(!columns.length)throw Error('No complete records to preview.');
  return {relation,columns,rows,truncated};
}

function* arffLineParts(line:string){
  let start=0,quote='';
  for(let i=0;i<line.length;i++){
    const c=line[i];
    if(quote){if(c==='\\')i++;else if(c===quote)quote='';}
    else if(c==="'"||c==='"')quote=c;
    else if(c===','){yield line.slice(start,i);start=i+1;}
  }
  if(line.trim())yield line.slice(start);
}
