import {expect,it} from 'vitest';
import {algorithmTrace} from '../src/analysis/algorithmTrace';

it('counts comparisons and swaps without mutating the example',()=>{
  const input=[3,2,1];
  const {frames}=algorithmTrace('Insertion sort',input,0);
  expect(input).toEqual([3,2,1]);
  expect(frames[0].values).toEqual(input);
  expect(frames[frames.length-1]).toMatchObject({values:[1,2,3],counts:{Comparisons:3,Swaps:3}});
});
it('reports an absent binary search target',()=>{
  const {frames}=algorithmTrace('Binary search',[2,1,3],4);
  expect(frames[frames.length-1].note).toContain('absent');
});
it('records both sides of recursive calls',()=>{
  const {frames}=algorithmTrace('Factorial',[5],0);
  expect(frames[frames.length-1].note).toContain('120');
  expect(frames[frames.length-1].counts).toEqual({Calls:6,Returns:6});
  expect(()=>algorithmTrace('Factorial',[13],0)).toThrow();
});
it('visits the left subtree before its parent',()=>{
  const {frames}=algorithmTrace('Tree traversal',[4,2,6,1,3,5,7],0);
  expect(frames[frames.length-1].done).toEqual([3,1,4,0,5,2,6]);
});
it('processes every undirected edge twice even with cycles and duplicate values',()=>{
  const {frames,edges}=algorithmTrace('Graph search',[1,1,2,3,4],2);
  const end=frames[frames.length-1];
  expect(end.done[0]).toBe(2);
  expect(new Set(end.done).size).toBe(5);
  expect(end.counts['Neighbors checked']).toBe(edges.length*2);
});
