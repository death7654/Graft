import {expect,it} from 'vitest';
import {previewDataset} from '../src/services/dataset';
import {experiment,metrics,fitScaler,preprocess,type Recipe} from '../src/services/learningModels';

const recipe:Recipe={features:[0],target:1,task:'regression',seed:7,percent:20,activation:'Relu',width:4,epochs:10};
const data=()=>previewDataset('tiny.csv',['x,y',...Array.from({length:20},(_,i)=>[i,i*2].join(','))].join('\n'));

it('replays the split and keeps held-out inputs out of training',()=>{
  const table=data(),a=experiment(table,recipe);
  expect(experiment(table,recipe)).toEqual(a);
  expect(a.test).toBe(4);
  expect(a.activation.hidden).toHaveLength(4);
  table.rows[a.rows[0].id][0]='90000';
  const b=experiment(table,recipe);
  expect(b.scaler).toEqual(a.scaler);
  expect(b.losses).toEqual(a.losses);
});
it('imputes training means and rejects unusable shapes',()=>{
  expect(preprocess([null],fitScaler([[1],[null],[3]]))).toEqual([0]);
  expect(()=>fitScaler([[null]])).toThrow(/missing/);
  expect(()=>experiment(data(),{...recipe,target:0})).toThrow(/target/);
  expect(()=>experiment({...data(),truncated:true},recipe)).toThrow(/full dataset/);
});
it('scores held-out predictions with macro averages',()=>{
  const m=metrics([0,0,1,1],[0,1,1,1],2);
  expect(m.matrix).toEqual([[1,1],[0,2]]);
  expect(m.scores.precision).toBeCloseTo(5/6);
  expect(m.scores.recall).toBe(.75);
  expect(m.scores.accuracy).toBe(.75);
  expect(metrics([1,1],[2,2],0).scores.R2).toBeNull();
  const table=data();
  table.rows.forEach((row,i)=>row[1]=i%2?'a':'b');
  const run=experiment(table,{...recipe,task:'classification'});
  expect(run.models).toHaveLength(3);
  expect(run.activation.out).toHaveLength(2);
});
