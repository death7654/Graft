import {structural} from '../../structural';
export default {kind:'structural',load:async()=>structural({
  hash:true,
  validate(rows,error){
    let last=rows.length-1;
    while(last>=0&&!rows[last].trim())last--;
    for(let i=0;i<=last;i++){
      const bad=/^\s*(?:->>?|<<?-)|(?:<<?-|->>?|\|>)\s*(?=;|[)}])/.exec(rows[i]);
      if(bad)error(i+1,bad.index+1,'Incomplete R assignment or pipe');
    }
    const tail=last>=0&&/(?:<<?-|->>?|\|>)\s*$/.exec(rows[last]);
    if(tail)error(last+1,tail.index+1,'Expected a value, assignment target or pipe destination');
  }
})} as const;
