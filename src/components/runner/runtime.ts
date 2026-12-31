/** Compare output lines without treating blank lines, hexadecimal strings or infinities as numbers. */
export function sameOutput(a:string,b:string){
  const rows=(s:string)=>s.replace(/\r\n/g,'\n').replace(/\n$/,'').split('\n');
  const x=rows(a),y=rows(b);
  const decimal=/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
  return x.length===y.length&&x.every((line,i)=>{
    if(line===y[i])return true;
    if(!decimal.test(line)||!decimal.test(y[i]))return false;
    const p=Number(line),q=Number(y[i]);
    if(!Number.isFinite(p)||!Number.isFinite(q))return false;
    if(Number.isInteger(p)&&Number.isInteger(q))return Number.isSafeInteger(p)&&p===q;
    return Math.abs(p-q)<=1e-5*Math.max(Math.abs(p),Math.abs(q));
  });
}
export function diagnosticLine(entry:string,message:string){
  const path=entry.replace(/\\/g,'/').replace(/[.*+?^$\\{}()|[\]]/g,'\\$&');
  const pattern=new RegExp('(?:^|[/\\s"(:])'+path+'(?:"?, line |:|\\()(\\d+)','i');
  const matches=message.replace(/\\/g,'/').split('\n').flatMap(row=>{
    const match=pattern.exec(row);
    return match?[{line:Number(match[1]),row}]:[];
  });
  return (entry.endsWith('.py')?matches[matches.length-1]:matches.find(m=>/error/i.test(m.row))??matches[0])?.line;
}
export function breakpointLines(input:string,code:string){
  const lines=[...new Set(input.split(',').map(s=>Number(s.trim())))];
  const count=code.split('\n').length-Number(code.endsWith('\n'));
  return lines.length<=32&&lines.every(n=>Number.isInteger(n)&&n>0&&n<=count)?lines:[];
}
