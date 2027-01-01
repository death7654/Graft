import {beforeAll,expect,it} from 'vitest';
import {readFile} from 'node:fs/promises';
import {BUILTIN} from '../src/languages/builtin';
import {loadSyntax} from '../src/languages/syntaxAssets';
import {setCustomIndex} from '../src/languages/customInfo';
import {checkRepair,evaluateLesson,grade,history,incomplete,lessons} from '../src/components/learn/curriculum';
import {runProgram} from '../src/engine/interpreter';

beforeAll(async()=>{
  setCustomIndex(BUILTIN);
  await loadSyntax(url=>readFile(url.replace(/^\//,'')));
},30000);

it.each(BUILTIN)('runs the progressive $id lessons with independent expected answers',lang=>{
  const path=lessons(lang);
  expect(new Set(path.map(l=>l.id)).size).toBe(path.length);
  expect(path.some(l=>!l.build)).toBe(true);
  for(const n of [1,2,3,4,5,6]){
    const answers:Record<string,number[]>={
      state:[n+2],choice:[Number(n%2===0)],count:Array.from({length:n},(_,i)=>n-i),
      sum:[n*(n+1)/2],list:[n*n],recursion:[[1,2,6,24,120,720][n-1]],repair:[n+1],parity:[Number(n%2!==0)]
    };
    for(const lesson of path){
      if(!lesson.build&&n!==1)continue;
      const result=evaluateLesson(lesson,lang,n);
      expect(result.error,lesson.title).toBeUndefined();
      if(lesson.build)expect(result.output,lesson.title).toEqual(answers[lesson.id].map(String));
      if(lesson.id==='recursion'){
        const calls=result.steps!.flatMap(s=>s.call?[s.call]:[]);
        expect(new Set(calls.map(c=>c.id)).size).toBe(n);
        expect(Math.max(...calls.map(c=>c.depth))).toBe(n-1);
        expect(result.steps!.at(-1)?.call).toBeUndefined();
      }
    }
  }
  expect(checkRepair('<',lang)).toBe('');
  expect(checkRepair('==',lang,true)).toBe('');
  expect(checkRepair('!=',lang,true)).toContain('Input 1');
  for(const wrong of ['<=','>','=='])expect(checkRepair(wrong,lang)).toContain('Input 1');
});
it('shows the first mismatched line without revealing the answer',()=>{
  expect(grade(['0','2'],'0\r\n2\r\n')).toBe('');
  expect(grade(['0','2'],'0')).toContain('line 2');
  expect(grade(['0'],'0\n2')).toContain('Extra output');
});
it('distinguishes executed iterations from unreachable loops and incomplete results',()=>{
  const language=BUILTIN[0];
  const sum=lessons(language).find(l=>l.id==='sum')!;
  const {steps}=evaluateLesson(sum,language,4);
  expect(history(steps!,'total').map(x=>x.value)).toEqual(['0','1','3','6','10']);
  expect(steps!.filter(s=>s.inLoop)).toHaveLength(4);
  const dead=runProgram([{kind:'repeat',times:{k:'num',v:0},id:'dead',body:[{kind:'break',id:'skip'}]}]);
  expect(dead.some(s=>s.inLoop)).toBe(false);
  expect(incomplete(Array(400).fill(dead[0]))).toContain('limit');
  expect(incomplete([{...dead[0],label:'Skipped native'}])).toContain('Native Run');
});
