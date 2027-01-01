export interface DraftFix {
  language:string;
  source:string;
  line:number;
  before:string;
  after:string;
  offset:number;
  insert:string;
  reason:string;
}

// Only suggest punctuation at the end of a single, unambiguous line.
// The original source doubles as a revision guard for the preview and undo.
export function suggestFix(language:string,source:string,line:number,message:string):DraftFix|undefined{
  if(!Number.isSafeInteger(line)||line<1||source.length>500_000)return;
  let start=0;
  for(let i=1;i<line;i++){
    const end=source.indexOf('\n',start);
    if(end===-1)return;
    start=end+1;
  }
  const next=source.indexOf('\n',start);
  const before=source.slice(start,next<0?undefined:next).replace(/\r$/,'');
  if(before.length>500)return;
  const code=before.trimEnd();
  const trimmed=code.trimStart();
  if(!trimmed||/['"\x60\\#]|\/\/|\/\*|\*\//.test(trimmed))return;
  let insert='',reason='';
  const expectedClose=/(?:expected|missing)\s+['"\x60]?([)\]])|([)\]])['"\x60]?\s+expected/i.exec(message);
  if(expectedClose&&['javascript','typescript','ruby','r','lua','python','rust','c','cpp','java','csharp'].includes(language)){
    const closer=expectedClose[1]??expectedClose[2];
    const stack:string[]=[];
    for(const c of trimmed){
      if(c==='('||c==='[')stack.push(c==='('?')':']');
      if((c===')'||c===']')&&stack.pop()!==c)return;
    }
    // Never close an expression that appears to continue on another line.
    if(stack.length!==1||stack[0]!==closer||!/[a-zA-Z0-9_)\]]$/.test(trimmed)||
      source.slice(start+before.length).trim()||/[{};]/.test(trimmed))return;
    insert=closer;
    reason='The parser expected a closing '+(closer===')'?'parenthesis.':'square bracket.');
  }else if(language==='lua'&&/^if\s+[\w.]+\s*(?:==|~=|<=|>=|<|>)\s*[\w.]+$/.test(trimmed)&&
    /then/i.test(message)&&next>=0){
    insert=' then';
    reason='Lua uses then between an if condition and its body.';
  }else if(language==='python'&&/^(?:(?:if|elif|while)\s+[^:;]+|for\s+\w+\s+in\s+[^:;]+|def\s+\w+\s*\([^():]*\)|else|try|finally)$/.test(trimmed)){
    if(next===-1||/[=<>+\-*/%.,(]$/.test(trimmed))return;
    const following=source.slice(next+1).split('\n',1)[0];
    if(!following.trim()||following.length-following.trimStart().length<=code.length-trimmed.length)return;
    insert=':';
    reason='A colon introduces the indented group below this line.';
  }else if(['c','cpp','java','csharp','rust'].includes(language)&&
    /(?:expected|missing)\s+['"\x60]?;|semicolon|;\s*expected/i.test(message)&&
    !/[;{}:]$/.test(trimmed)&&!/^(if|else|while|for|switch|catch|match)\b/.test(trimmed)&&
    /(?:\w|\)|\])$/.test(trimmed)&&!/[{};]/.test(trimmed)){
    insert=';';
    reason='The parser expected a semicolon to end this statement.';
  }else return;
  return {source,language,line,before,after:code+insert+before.slice(code.length),offset:start+code.length,insert,reason};
}

export function applyFix(fix:DraftFix,language:string,current:string){
  if(language!==fix.language||current!==fix.source)return;
  return current.slice(0,fix.offset)+fix.insert+current.slice(fix.offset);
}
