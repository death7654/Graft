import type {Checker,GrammarProvider} from '../../syntax';

type Token={text:string;line:number;col:number;kind:'name'|'value'|'op'};
class Invalid extends Error{
  constructor(readonly token:Token,reason:string){super(reason);}
}
const reserved=new Set('if else for in while repeat function next break'.split(' '));
const constants=new Set('TRUE FALSE NULL Inf NaN NA NA_real_ NA_character_ NA_integer_ NA_complex_'.split(' '));
const pairs:Record<string,string>={'(':')','[':']','{':'}'};
const levels=new Map<string,number>();
['?','=','<- <<- :=','-> ->>','~','| ||','& &&','!','< > <= >= == !=','+ -','* /','%% |>',':','^ **','$ @',':: :::']
  .forEach((group,i)=>group.split(' ').forEach(op=>levels.set(op,i+1)));
const right=new Set(['=','<-','<<-',':=','^','**']);

function lex(code:string){
  const tokens:Token[]=[],parts:string[]=[];
  const re=/[^\S\n]+|#[^\n]*|[rR]["']-*[([{]|(?:0[xX](?:[\da-fA-F]+\.?[\da-fA-F]*|\.[\da-fA-F]+)(?:[pP][+-]?\d+)?|(?:\d+\.?\d*|\.\d+)(?:[Ee][+-]?\d+)?)[Li]?|(?:\p{L}|\.(?!\d))[\p{L}\p{N}._]*|%[^%\n]*%|:::|::|:=|<<-|->>|<-|->|>=|<=|==|!=|&&|\|\||\|>|\*\*|\[\[|[\s\S]/uy;
  let line=1,base=0,start=0,pos=0;
  while(pos<code.length){
    re.lastIndex=pos;
    let text=re.exec(code)![0];
    const t:Token={line,col:pos-base+1,text,kind:'op'};
    if(text.startsWith('#')){
      parts.push(code.slice(start,pos),' '.repeat(text.length));start=pos+text.length;
    }else if(text.trim()||text==='\n'){
      if(/^[rR]["']/.test(text)){
        const close=pairs[text.slice(-1)]+text.slice(2,-1)+text[1];
        const end=code.indexOf(close,pos+text.length);
        if(end<0)throw new Invalid(t,'Unterminated raw string');
        text=code.slice(pos,end+close.length);t.kind='value';
      }else if(['"',"'","\u0060"].includes(text)){
        let j=pos+1;
        while(j<code.length&&code[j]!==text)j+=code[j]==='\\'?2:1;
        if(j>=code.length)throw new Invalid(t,'Unterminated string or quoted name');
        t.kind=text==='\u0060'?'name':'value';text=code.slice(pos,j+1);
      }else if(constants.has(text)||/^(?:\d|\.\d)/.test(text))t.kind='value';
      else if(!reserved.has(text)&&/^[\p{L}.]/u.test(text))t.kind='name';
      t.text=text;tokens.push(t);
    }
    for(let j=0;j<text.length;j++)if(text[j]==='\n'){line++;base=pos+j+1;}
    pos+=text.length;
  }
  tokens.push({line,col:pos-base+1,kind:'op',text:''});
  return {tokens,source:parts.join('')+code.slice(start)};
}

// Recursive descent for statements, precedence climbing for infix expressions.
const parse:Checker=code=>{
  try{
    const {tokens,source}=lex(code);
    const statementLines:number[]=[];
    let i=0,depth=0;
    const peek=()=>tokens[i].text;
    const skip=()=>{while(peek()==='\n')i++;};
    const fail=(msg:string):never=>{throw new Invalid(tokens[i],msg);};
    const accept=(s:string)=>{if(peek()!==s)return false;i++;return true;};
    function expect(s:string){if(!accept(s))fail('Expected '+s);}
    function name(){
      if(tokens[i].kind!=='name')fail('Expected a name');
      return tokens[i++].text;
    }
    function statements(close:string){
      skip();
      while(peek()!==close){
        if(!peek())fail('Expected '+close);
        if(!close)statementLines.push(tokens[i].line);
        expression();
        if(peek()!==close&&!accept(';')&&peek()!=='\n')fail('Expected a newline or semicolon');
        skip();
      }
      if(close)i++;
    }
    function args(end:string,formal=false){
      const names=new Set<string>();
      skip();if(accept(end))return;
      for(;;){
        if(formal){
          const key=name();
          if(names.has(key))throw new Invalid(tokens[i-1],'Duplicate parameter '+key);
          names.add(key);skip();
          if(accept('='))expression(1,true);
        }else{
          if(tokens[i].kind!=='op'&&tokens[i+1]?.text==='='){i+=2;skip();}
          if(peek()!==','&&peek()!==end)expression(1,true);
        }
        skip();if(accept(end))return;
        expect(',');skip();
      }
    }
    function expression(min=1,joined=false){
      if(++depth>400)fail('Expression nesting exceeds 400 levels');
      skip();
      const t=tokens[i],op=t.text;
      if(t.kind!=='op'||op==='break'||op==='next'||op==='_')i++;
      else if(accept('{'))statements('}');
      else if(accept('(')){expression(1,true);expect(')');}
      else if(accept('function')||accept('\\')){skip();expect('(');args(')',true);expression(1,joined);}
      else if(accept('repeat'))expression(1,joined);
      else if(accept('if')||accept('while')||accept('for')){
        skip();expect('(');skip();
        if(op==='for'){name();skip();expect('in');}
        expression(1,true);expect(')');expression(1,joined);
        if(op==='if'){
          const checkpoint=i;skip();
          if(accept('else'))expression(1,joined);else i=checkpoint;
        }
      }else if(['!','+','-','~','?'].includes(op)){
        i++;expression(op==='+'||op==='-'?14:levels.get(op)!,joined);
      }else fail('Expected an expression');
      let comparison=false;
      for(;;){
        if(joined)skip();
        if(accept('(')){args(')');continue;}
        if(accept('[[')){args(']');skip();expect(']');continue;}
        if(accept('[')){args(']');continue;}
        const infix=peek();
        const p=infix.startsWith('%')&&infix.length>1?12:levels.get(infix);
        if(!p||p<min)break;
        if(p===9&&comparison)fail('Comparisons cannot be chained');
        comparison=p===9;
        i++;skip();
        if(p>=15){
          if(tokens[i].kind!=='name'&&!/^['"]/.test(peek()))fail('Expected a field or namespace member');
          i++;
        }else expression(right.has(infix)?p:p+1,joined);
      }
      depth--;
    }
    statements('');
    return {diagnostics:[],source,statementLines};
  }catch(err){
    if(!(err instanceof Invalid))throw err;
    const {line,col}=err.token;
    return {diagnostics:[{line,col,message:err.message}]};
  }
};
export default {kind:'parser',load:async()=>parse} satisfies GrammarProvider;
