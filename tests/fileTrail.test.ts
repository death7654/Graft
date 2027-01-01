import {expect,it} from 'vitest';
import {visit,type Trail} from '../src/components/project/useFileTrail';

it('skips repeated visits and drops the forward branch after opening a different file',()=>{
  const initial:Trail={entries:['src/a','src/b','src/c'],cursor:1};
  expect(visit(initial,'src/b')).toBe(initial);
  expect(visit(initial,'src/d')).toEqual({entries:['src/a','src/b','src/d'],cursor:2});
  expect(initial.entries[2]).toBe('src/c');
});

it('bounds file history and keeps the newest file selected',()=>{
  let trail:Trail={entries:[],cursor:-1};
  for(let i=0;i<120;i++)trail=visit(trail,'file'+i);
  expect(trail.entries).toHaveLength(100);
  expect(trail.entries[0]).toBe('file20');
  expect(trail.entries[trail.cursor]).toBe('file119');
});
