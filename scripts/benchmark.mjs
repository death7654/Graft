export function benchmark(languages,parse,symbolIndex,syntax) {
  const lang=languages.find(l=>l.id==='python');
  const start=performance.now(),files=[],times=[];
  for(let i=0;i<10000;i++){
    const source='item_'+i+' = '+i+'\nprint(item_'+i+')\n';
    const before=performance.now();
    const {prog}=parse(source,lang);
    times.push(performance.now()-before);
    files.push({name:'item_'+i,program:prog});
  }
  const index=symbolIndex(files).byName;
  const buildMs=performance.now()-start;
  const before=performance.now();
  for(let i=0;i<100000;i++)if(index.get('item_'+(i%10000))?.[0]?.file!==i%10000)throw Error('Index mismatch');
  const lookupMs=performance.now()-before;
  const spec=syntax.syntaxOf(lang);
  const base=Array.from({length:3000},(_,i)=>'x'+i+' = '+i+'\n').join('');
  const session=new syntax.SyntaxSession();
  const measure=(useSession)=>{
    const samples=[];
    for(let i=0;i<16;i++){
      const source=base.replace('x1500 = 1500','x1500 = '+i);
      const start=performance.now();
      const tree=syntax.treeOf(source,spec,useSession?session:undefined);
      if(!tree)throw Error('Python grammar unavailable');
      tree.delete();
      if(i)samples.push(performance.now()-start);
    }
    return samples.sort((a,b)=>a-b)[7];
  };
  let syntaxMedianMs;
  try {syntaxMedianMs={fresh:measure(false),incremental:measure(true)};}
  finally {session.dispose();}
  const synthetic=Array.from({length:100000},(_,i)=>({name:'unit_'+i,
    program:[{kind:'set',name:'v_'+i,value:{k:'num',v:i},id:'stmt'}]}));
  const begin=performance.now();
  const large=symbolIndex(synthetic);
  const indexMs=performance.now()-begin;
  const timings=[];
  for(let i=0;i<10000;i++){
    const file=(i*7919)%synthetic.length;
    const key='v_'+file;
    const t=performance.now();
    const result=large.byName.get(key);
    timings.push(performance.now()-t);
    if(result?.[0]?.file!==file)throw Error('Large index mismatch');
  }
  const project={files:synthetic.length,sites:large.count,indexMs,lookupP95ms:timings.sort((a,b)=>a-b)[9499]};
  return {project,syntaxMedianMs,files:index.size,buildMs,parseP95ms:times.sort((a,b)=>a-b)[9499],lookups:100000,lookupMs};
}
