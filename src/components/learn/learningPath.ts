import {BUILTIN} from '../../languages/builtin';
import {evaluateLesson,lessons,repairLoop,repairParity,type Lesson} from './curriculum';

const goals:Record<string,[string,string[]]>={
  state:['Track how assignment changes a stored value.',[]],
  choice:['Use a remainder to predict which branch runs.',['state']],
  count:['Trace the order of a loop test, print and update.',['state','choice']],
  sum:['Calculate a running total across iterations.',['count']],
  list:['Find an element after repeated appends.',['count']],
  recursion:['Explain how recursive calls return to their callers.',['choice','count']],
  parity:['Repair the condition for an even number.',['choice']],
  repair:['Find and repair a loop boundary error.',['count']]
};
export function objective(lesson:Lesson){
  const [goal,needs]=goals[lesson.id]??['Explain and predict '+lesson.title.toLowerCase()+'.',['state']];
  return {goal,needs};
}
export function recommend(path:Lesson[],passed:string[],placed:string[]){
  const known=new Set([...passed,...placed]);
  const next=path.findIndex(l=>!known.has(l.id)&&objective(l).needs.every(k=>known.has(k)));
  return next<0?path.findIndex(l=>!passed.includes(l.id)):next;
}
export const placement=[
  {id:'state',question:'Score starts at 3. Add 2, then double the result. What is score?',answer:'10'},
  {id:'choice',question:'Print 1 for even numbers and 0 for odd numbers. What prints for 7?',answer:'0'},
  {id:'count',question:'Start at 3. While positive, print and then subtract 1. How many lines print?',answer:'3'}
];
export function lessonReplay(language:string,id:string,n:number){
  const pack=BUILTIN.find(p=>p.id===language);
  const lesson=pack&&lessons(pack).find(l=>l.id===id);
  if(!pack||!lesson)throw Error('Only built-in lessons can be shared.');
  const run=evaluateLesson(lesson.repair?{...lesson,build:v=>id==='parity'?repairParity('==',v):repairLoop('<',v)}:lesson,pack,n);
  if(!run.program)throw Error(run.error);
  // Construct the payload from a fresh fixture. Never serialize application state.
  const data=JSON.stringify({title:lesson.title,source:run.source,narration:lesson.explanation,
    trace:run.steps.map(s=>({label:s.label,output:s.output,values:s.memory.variables.map(v=>v.name+' = '+v.value)}))
  }).replace(/</g,'\\u003c');
  return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; script-src \'unsafe-inline\'">'+
    '<title>Graft lesson</title><style>body{font:17px/1.5 system-ui;max-width:46rem;margin:auto;padding:5%;color:#173934;background:#fafbf8}pre{white-space:pre-wrap;background:#e5f0eb;padding:1em;border-radius:12px}button{padding:.7em;margin-right:.5em}input{width:100%}</style>'+
    '<h1></h1><p></p><pre id="source"></pre><input aria-label="Trace step" type="range" min="0" value="0"><button>Back</button><button>Play</button><button>Next</button><pre aria-live="polite" id="detail"></pre><script>'+
    'const d='+data+';const q=s=>document.querySelector(s),r=q("input"),[prev,play,next]=document.querySelectorAll("button");let t;'+
    'q("h1").textContent=d.title;q("p").textContent=d.narration;q("#source").textContent=d.source;r.max=d.trace.length-1;'+
    'function stop(){clearInterval(t);t=null;play.textContent="Play"}function draw(i){r.value=i;const s=d.trace[+r.value];prev.disabled=+r.value===0;next.disabled=r.value===r.max;if(next.disabled)stop();q("#detail").textContent=[(+r.value+1)+"/"+d.trace.length+"  "+s.label,...s.values,"Output",...s.output].join("\\n")}'+
    'r.oninput=()=>{stop();draw(+r.value)};prev.onclick=()=>{stop();draw(+r.value-1)};next.onclick=()=>{stop();draw(+r.value+1)};play.onclick=()=>{if(t)return stop();if(next.disabled)draw(0);play.textContent="Pause";t=setInterval(()=>draw(+r.value+1),850)};draw(0)</script></html>';
}
