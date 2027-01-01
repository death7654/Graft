import {languageHint} from './languageHints';
export type Location={file?:string;line?:number;column?:number;blockId?:string};
export type Finding=Location&{
  origin:'parser'|'compiler'|'runtime'|'simulator'|'language server';
  severity:'error'|'warning'|'information'|'hint';
  message:string;
  advice:string;
};
export function explainIssue(message:string,language=''){
  const specific=languageHint(language,message);
  if(specific)return specific;
  const hints:[RegExp,string][]=[
    [/undefined reference|unresolved external symbol|LNK2019|symbol\(s\) not found/i,'The linker could not find a definition. Include the source file or library that implements it, and compare the declaration with its definition.'],
    [/no such file or directory|cannot open include file|file not found|cannot find header/i,'Check the filename, capitalization and folder. For a header, add its parent directory to the include paths.'],
    [/cannot find (?:module|package)|no module named|ModuleNotFoundError|package .+ does not exist/i,'Check the import name and install the dependency in the environment selected for this run.'],
    [/cannot move out of|E0507/i,'The code tries to take ownership of a borrowed value. Borrow the element instead, or deliberately replace it if ownership must move.'],
    [/borrowed as mutable|cannot borrow|E0499|E0502/i,'A borrow overlaps another use. Finish reading the value before changing it, or shorten the lifetime of the first borrow.'],
    [/division by zero|divide by zero|zero divisor/i,'Check the number you divide by. Use an if block to handle zero before dividing.'],
    [/index out of|out of bounds|out of range|IndexError|invalid index/i,'Check the list length and position. In a zero-based list, the last position is length minus one.'],
    [/not declared|undeclared|undefined (?:name|variable)|unknown variable|not defined|unbound|cannot find (?:value|symbol)/i,'Check the spelling and scope of the name. Define it before the first instruction that reads it.'],
    [/expected a number|expected a numeric|numeric value|type mismatch|mismatched types|cannot convert|incompatible types|TypeError/i,'Compare the expected type with the value supplied. Text such as “5” and the number 5 can behave differently.'],
    [/unexpected indent|indentationerror|expected an indented/i,'Align statements in the same group. Indent the body of a condition, loop or function one level further.'],
    [/syntax|unexpected token|expected .+|unclosed|unterminated/i,'Read the marked line and the one above it. Look for a missing expression, closing quote, bracket or separator.'],
    [/recursion|call depth|stack overflow/i,'Find the condition that stops the function calling itself. Does each call move closer to it?'],
    [/time limit|timed out/i,'Check whether a loop can finish and whether the program is waiting for input.'],
    [/native run|not simulated|unsupported/i,'The simulator may not support this instruction. Check the block guide before using Native Run.']
  ];
  return hints.find(([pattern])=>pattern.test(message))?.[1]??'Start with the first reported problem. Review the last change and the inputs to that instruction.';
}

export function finding(origin:Finding['origin'],message:string,location:Location={},severity:Finding['severity']='error',language=''):Finding{
  return {origin,message,...location,severity,advice:explainIssue(message,language)};
}

// Preserve raw stderr separately. A path suffix must identify exactly one
// staged file before it can be used for editor navigation.
export function nativeFindings(stderr:string,origin:'compiler'|'runtime',files:string[],language=''){
  const paths=files.map(path=>path.replace(/\\/g,'/'));
  function resolve(raw:string){
    const normalized=raw.trim().replace(/\\/g,'/').replace(/^\.\//,'');
    if(paths.includes(normalized))return normalized;
    const candidates=paths.filter(path=>normalized.endsWith('/'+path));
    return candidates.length===1?candidates[0]:undefined;
  }
  const results:Finding[]=[];
  const rows=stderr.replace(/\x1b\[[0-9;]*m/g,'').split(/\r?\n/);
  let traceback:Location|undefined;
  for(const row of rows){
    if(results.length>=50)break;
    const frame=row.match(/^\s*File "(.+)", line (\d+)/);
    if(frame){traceback={file:resolve(frame[1]),line:Number(frame[2])};continue;}
    if(traceback&&/^\w*(?:Error|Exception):/.test(row)){
      results.push(finding(origin,row,traceback));traceback=undefined;continue;
    }
    const match=row.match(/^(.+?):(\d+)(?::(\d+))?:\s*(?:fatal )?(error|warning)(?:\[[^\]]+\])?:\s*(.*)$/i)
      ??row.match(/^(.+?)\((\d+)(?:,(\d+))?\)\s*:\s*(?:fatal )?(error|warning)\b(.*)$/i);
    if(match){
      results.push(finding(origin,row,{file:resolve(match[1]),line:Number(match[2]),column:match[3]?Number(match[3]):undefined},
        match[4].toLowerCase()==='warning'?'warning':'error'));
      continue;
    }
    if(/^error(?:\[.*?\])?:/i.test(row)){
      results.push(finding(origin,row));continue;
    }
    const arrow=row.match(/^\s*-->\s+(.+):(\d+):(\d+)/);
    const last=results[results.length-1];
    if(arrow&&last&&!last.line){
      last.file=resolve(arrow[1]);last.line=Number(arrow[2]);last.column=Number(arrow[3]);
    }
  }
  if(!results.some(r=>r.severity==='error')){
    const first=rows.find(s=>/undefined reference|unresolved external|LNK2019|time limit/i.test(s))??rows.find(s=>s.trim());
    if(first)results.unshift(finding(origin,first));
  }
  for(const item of results)item.advice=explainIssue(item.message,language);
  return results;
}
