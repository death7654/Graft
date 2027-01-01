import {it,expect} from 'vitest';
import {BUILTIN} from '../src/languages/builtin';
import {lessons} from '../src/components/learn/curriculum';
import {recommend,objective,lessonReplay} from '../src/components/learn/learningPath';
import {shortcuts,conflict,chord} from '../src/components/layout/StudySettings';

it.each(BUILTIN)('routes $id lessons without prerequisites pointing outside the path',pack=>{
  const path=lessons(pack);
  for(const lesson of path)for(const prior of objective(lesson).needs){
    expect(path.some(candidate=>candidate.id===prior)).toBe(true);
  }
  expect(path[recommend(path,[],[])].id).toBe('state');
  expect(path[recommend(path,['state'],[])].id).toBe('choice');
  expect(path[recommend(path,[],['state','choice','count'])].id).toBe('sum');
  expect(recommend(path,path.map(l=>l.id),[])).toBe(-1);
});

it('exports a self-contained lesson and rejects non-built-in examples',()=>{
  const html=lessonReplay('python','state',3);
  expect(html).toContain('Follow a value');
  expect(html).toContain('Trace step');
  expect(html).toContain('default-src');
  expect(html).not.toMatch(/<script src=|localStorage|indexedDB|fetch\(/i);
  expect(()=>lessonReplay('python','private-note',1)).toThrow(/built-in/);
});

it('normalizes command keys and rejects conflicting and reserved assignments',()=>{
  expect(chord({key:'p',ctrlKey:false,metaKey:true,shiftKey:true,altKey:false})).toBe('Ctrl+Shift+P');
  for(const action of Object.keys(shortcuts) as (keyof typeof shortcuts)[]){
    expect(conflict(shortcuts,action,shortcuts[action])).toBe('');
  }
  expect(conflict(shortcuts,'Run','F10')).toContain('Step');
  expect(conflict(shortcuts,'Search','Ctrl+S')).toBeTruthy();
  expect(conflict(shortcuts,'Reset','Ctrl+Alt+Z')).toBeTruthy();
  expect(conflict(shortcuts,'Focus','Shift+F7')).toBe('');
});
