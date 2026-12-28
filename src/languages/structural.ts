
import type {Checker,Diagnostic} from './syntax';

type Options={
  hash?:boolean;verbatim?:boolean;
  validate:(rows:string[],error:(line:number,col:number,message:string)=>void)=>void;
};

// Keep source coordinates stable while masking strings for rules and comments for templates.
export function structural(options:Options):Checker{
  const pairs:Record<string,string>={'(':')','[':']','{':'}'};
  return code=>{
    const diagnostics:Diagnostic[]=[];
    const error=(line:number,col:number,message:string)=>{
      if(diagnostics.length<20)diagnostics.push({line,col,message});
    };
    const stack:{line:number;col:number;close:string}[]=[];
    const source:string[]=[],rows:string[]=[];
    let closing='',opened=0;
    for(const [index,raw] of code.split('\n').entries()){
      const line=index+1;
      let i=0,masked='',clean='';
      const mask=(end:number,literal=false)=>{
        const spaces=' '.repeat(end-i);
        masked+=literal?'v'+spaces.slice(1):spaces;
        clean+=literal?raw.slice(i,end):spaces;
        i=end;
      };
      while(i<raw.length){
        if(closing){
          const end=raw.indexOf(closing,i);
          if(end<0){mask(raw.length,closing!=='*/');break;}
          mask(end+closing.length,closing!=='*/');closing='';continue;
        }
        if(raw.startsWith(options.hash?'#':'//',i)){mask(raw.length);break;}
        if(!options.hash&&raw.startsWith('/*',i)){closing='*/';opened=line;mask(i+2);continue;}
        if(!options.hash&&raw.startsWith('"""',i)){closing='"""';opened=line;mask(i+3,true);continue;}
        const c=raw[i];
        if(c==='"'||c==="'"||(options.hash&&c==='\u0060')){
          const verbatim=options.verbatim&&c==='"'&&raw[i-1]==='@';
          let j=i+1,closed=false;
          while(j<raw.length){
            const x=raw[j++];
            if(x==='\\'&&!verbatim&&j<raw.length){j++;continue;}
            if(x!==c)continue;
            if(verbatim&&raw[j]===c){j++;continue;}
            closed=true;break;
          }
          if(!closed)error(line,i+1,'Unclosed string or quoted name');
          mask(j,true);continue;
        }
        if(pairs[c])stack.push({line,col:i+1,close:pairs[c]});
        else if(')]}'.includes(c)){
          const open=stack.pop();
          if(open?.close!==c)error(line,i+1,open?'Expected '+open.close+' before '+c:'Unexpected '+c);
        }
        masked+=c;clean+=c;i++;
      }
      rows.push(masked);source.push(clean);
    }
    if(closing)error(opened,1,'Missing '+closing);
    const open=stack.pop();
    if(open)error(open.line,open.col,'Missing '+open.close);
    options.validate(rows,error);
    return {source:source.join('\n'),diagnostics:diagnostics.sort((a,b)=>a.line-b.line||a.col-b.col)};
  };
}

export function managedGrammar(kind:'java'|'csharp'){
  return structural({verbatim:kind==='csharp',
    validate(rows,error){
      rows.forEach((line,i)=>{
        const missing=/=\s*;|\b(?:while|if)\s*\(\s*\)|\bclass\s*\{/.exec(line);
        if(missing)error(i+1,missing.index+1,'Expected an expression or class name');
        const each=(kind==='java'?/\bfor\s*\([^;:()]*\s+in\s+/:/\bforeach\s*\([^()]*?\s+:\s+/).exec(line);
        if(each)error(i+1,each.index+1,kind==='java'?'Use a colon in an enhanced for loop':'Use in between the item and the collection');
      });
    }});
}
