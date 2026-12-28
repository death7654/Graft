import {structural} from '../../structural';
export default {kind:'structural',load:async()=>structural({
  hash:true,
  validate(rows,error){
    const blocks:{word:string;line:number}[]=[];
    rows.forEach((row,i)=>{
      const text=row.trim();
      const opener=/^(?:private\s+|public\s+)?(def|class|module|unless|if|while|until|case|begin|for)\b/.exec(text);
      if(/^end\b/.test(text)){
        if(!blocks.pop())error(i+1,row.indexOf('end')+1,'Unexpected end');
      }else if(/^(?:else|elsif)\b/.test(text)&&!blocks.length)error(i+1,1,'Missing opening conditional');
      else if(!/\bend\s*$/.test(text)){
        if(opener&&!/^def\s+[\w.?!]+(?:\([^)]*\))?\s+=\s/.test(text))blocks.push({word:opener[1],line:i+1});
        else if(/\bdo\s*(?:\|[^|]*\|)?\s*$/.test(text))blocks.push({word:'do',line:i+1});
      }
    });
    const open=blocks.pop();
    if(open)error(open.line,1,'Missing end for '+open.word);
  }
})} as const;
