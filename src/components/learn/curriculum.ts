import type {ExecutionStep,Expr,LanguageConfigJSON,Stmt} from '../../types';
import {runProgram} from '../../engine/interpreter';
import {simLookup} from '../../languages/customInfo';
import {parseCode} from '../../languages/parser';
import {generate} from '../../languages/generator';

const num=(v:number):Expr=>({k:'num',v});
const read=(n:string):Expr=>({k:'var',n});
const bin=(op:string,a:Expr,b:Expr):Expr=>({k:'bin',op,a,b});
const show=(value:Expr):Stmt=>({id:'show',kind:'print',value});
const set=(name:string,value:Expr):Stmt=>({id:'set-'+name,kind:'set',name,value});
const recur=(a:Expr):Expr=>({k:'call',name:'factorial',args:[a]});
export interface Lesson {
  id:string; level:string; title:string; hint:string; explanation:string;
  build?:(n:number)=>Stmt[];source?:string;repair?:boolean;
}
const common:Lesson[]=[
  {id:'state',level:'Beginner',title:'Follow a value',
    hint:'Read the assignment first. Then add two to the stored number.',
    explanation:'The assignment gives score its starting value. The change block replaces that value before it is printed.',
    build:n=>[set('score',num(n)),{id:'update',kind:'change',name:'score',value:num(2)},show(read('score'))]},
  {id:'choice',level:'Beginner',title:'Choose a branch',
    hint:'Only one branch prints. Does the number leave a remainder when divided by two?',
    explanation:'The remainder is zero for even numbers. The first branch prints 1 for even and the second prints 0 for odd.',
    build:n=>[set('value',num(n)),{id:'check',kind:'if',cond:bin('==',bin('%',read('value'),num(2)),num(0)),
      body:[show(num(1))],orelse:[{...show(num(0)),id:'odd'}]}]},
  {id:'count',level:'Intermediate',title:'Trace a countdown',
    hint:'Record the value before each decrement. Stop as soon as it reaches zero.',
    explanation:'The loop checks its condition before printing. Moving the decrement above the print would shift every line down by one.',
    build:n=>[set('left',num(n)),{id:'loop',kind:'while',cond:bin('>',read('left'),num(0)),
      body:[show(read('left')),{id:'dec',kind:'change',name:'left',value:num(-1)}]}]},
  {id:'sum',level:'Intermediate',title:'Build a running total',
    hint:'Start with zero. Add 1, then 2, and continue through the starting number.',
    explanation:'The total carries information from one iteration into the next. The print is outside the loop, so only the final sum appears.',
    build:n=>[set('total',num(0)),{id:'loop',kind:'for',name:'i',from:num(1),to:num(n+1),
      body:[{id:'accumulate',kind:'change',name:'total',value:read('i')}]},show(read('total'))]},
  {id:'list',level:'Intermediate',title:'Grow a collection',
    hint:'Each pass appends the square of the current number. Read the final element.',
    explanation:'The collection grows by one element per iteration. Watch the heap row change. The last position depends on the language’s indexing convention.',
    build:n=>[{id:'loop',kind:'for',name:'i',from:num(1),to:num(n+1),
      body:[{id:'append',kind:'push',name:'squares',value:bin('*',read('i'),read('i'))}]},
      show({k:'idx',a:read('squares'),b:num(n-1)})]},
  {id:'recursion',level:'Advanced',title:'Unwind a factorial',
    hint:'Follow the calls down to 1. Multiply the returned value by each waiting number.',
    explanation:'Every call has a different n. The base case returns 1. Each waiting frame multiplies by its own n as execution returns.',
    build:n=>[{id:'fn',kind:'function',name:'factorial',params:['n'],body:[
      {id:'base',kind:'if',cond:bin('<=',read('n'),num(1)),body:[{kind:'return',id:'one',value:num(1)}]},
      {id:'multiply',kind:'return',value:bin('*',read('n'),recur(bin('-',read('n'),num(1))))}
    ]},show(recur(num(n)))]}
];
export function repairLoop(op:string,n:number):Stmt[]{
  return [set('count',num(0)),{id:'loop',kind:'while',cond:bin(op,read('count'),num(n)),
    body:[{id:'inc',kind:'change',name:'count',value:num(1)}]},show(read('count'))];
}
export function repairParity(op:string,n:number):Stmt[]{
  return [set('value',num(n)),{id:'test',kind:'if',cond:bin(op,bin('%',read('value'),num(2)),num(0)),
    body:[show(num(1))],orelse:[{...show(num(0)),id:'other'}]}];
}
export function checkRepair(op:string,lang:LanguageConfigJSON,parity=false){
  if(parity){
    if(!['==','!=','<','>'].includes(op))return 'Choose a comparison.';
    for(const n of [1,2,0,5]){
      const steps=runProgram(repairParity(op,n),100,simLookup,[],false,undefined,undefined,lang.collections,undefined,lang.id);
      if(steps[steps.length-1]?.output[0]!==String(Number(n%2===0)))
        return 'Input '+n+' took the wrong branch. Check its remainder.';
    }
    return '';
  }
  if(!['<','<=','>','=='].includes(op))return 'Choose a comparison.';
  for(const n of [1,3,6,0]){
    const steps=runProgram(repairLoop(op,n),100,simLookup,[],false,undefined,undefined,lang.collections,undefined,lang.id);
    const value=steps[steps.length-1]?.output[0];
    if(value!==String(n))return 'Input '+n+' printed '+value+'. The counter should stop as soon as it reaches '+n+'.';
  }
  return '';
}
common.push({id:'repair',level:'Advanced',title:'Fix an extra iteration',repair:true,
  hint:'Should the loop body run when count already equals the input?',
  explanation:'Strictly less than stops before the unwanted increment. Less than or equal lets the body run once more.',
  build:n=>repairLoop('<=',n)});
common.push({id:'parity',level:'Intermediate',title:'Repair an inverted branch',repair:true,
  hint:'Which remainder means that a number is even?',
  explanation:'The even branch prints 1. Testing for equality to zero selects that branch for every even number, including zero.',
  build:n=>repairParity('!=',n)});
export function lessons(lang:LanguageConfigJSON):Lesson[]{
  return [...common,...(lang.customBlocks??[]).flatMap(b=>b.lesson?
    [{...b.lesson,id:'pack-'+b.id,level:lang.name}]:[])];
}
export function incomplete(steps:ExecutionStep[]){
  if(steps.length>=400)return 'The trace reached the 400-step limit. Try a smaller input.';
  if(steps.some(s=>/^(Skipped |Use Native Run)|\(not simulated/.test(s.label)))return 'Some blocks need Native Run. Use simulator blocks for this exercise.';
  return '';
}
export function evaluateLesson(lesson:Lesson,lang:LanguageConfigJSON,n:number){
  try{
    if(!Number.isInteger(n)||n<1||n>6)throw Error('Choose a number from 1 to 6.');
    const parsed=lesson.build?{prog:lesson.build(n),error:undefined}:parseCode(lesson.source??'',lang);
    if(!parsed.prog)throw Error(parsed.error?.msg||'Cannot read this example.');
    const program=parsed.prog;
    const rendered=lesson.build?generate(program,lang,{hasMain:true}):undefined;
    const source=rendered?rendered.lines.map(l=>l.text).join('\n'):lesson.source!;
    const steps=runProgram(program,400,simLookup,[],false,undefined,undefined,lang.collections,undefined,lang.id);
    const output=steps[steps.length-1]?.output;
    const reason=incomplete(steps);
    if(reason||!output?.length)throw Error(reason||'No output to predict.');
    return {source,program,steps,output,warnings:rendered?.warnings??[]};
  }catch(error){return {error:String(error)};}
}
export function grade(expected:string[],guess:string){
  const actual=guess.replace(/\r\n?/g,'\n').replace(/\n$/,'').split('\n');
  for(let i=0;i<Math.max(actual.length,expected.length);i++){
    if(actual[i]!==expected[i])return i>=expected.length?'Extra output at line '+(i+1)+'.':'Revisit line '+(i+1)+'.';
  }
  return '';
}
export function history(steps:ExecutionStep[],name:string){
  const changes:{step:number;value:string;scope:string}[]=[];
  let previous:string|undefined;
  steps.forEach((s,step)=>{
    const item=s.memory.variables.find(v=>v.name===name);
    const current=item?JSON.stringify([item.scope,item.value,s.stack.filter(f=>f.endsWith('()')).length]):undefined;
    if(current!==previous)changes.push({step,value:item?.value??'out of scope',scope:item?.scope??''});
    previous=current;
  });
  return changes;
}
