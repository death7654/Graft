import {expect,it} from 'vitest';
import {frameHistory} from '../src/analysis/frameHistory';
import type {ExecutionStep} from '../src/types';

it('separates recursive calls even when the outer return is recorded last',()=>{
  const steps:ExecutionStep[]=[2,1].map(id=>({
    call:{id,name:'factorial',depth:id-1,arguments:String(3-id)},
    index:2-id,blockId:'return',stack:[],label:'return',output:[],memory:{variables:[],heap:[],slotsUsed:0},returned:String(3-id)
  }));
  expect(frameHistory(steps).map(f=>f.events)).toEqual([
    [{step:1,label:'Return 2'}],[{step:0,label:'Return 1'}]
  ]);
});
