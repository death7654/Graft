import {chartPoints} from '../src/services/chartPoints';
import {expect,it} from 'vitest';
import {previewDataset} from '../src/services/dataset';
import {compute,csv,pipeline,statistics,transform} from '../src/services/dataLab';

it('distinguishes the preview from a complete parse and refuses partial exports',()=>{
  const text='value\n'+Array.from({length:502},(_,i)=>i).join('\n');
  const sample=previewDataset('x.csv',text);
  expect(statistics(sample,0).count).toBe(500);
  expect(()=>csv(sample)).toThrow(/partial/);
  expect(()=>transform(sample,0,'Normalize','')).toThrow(/all rows/);
  expect(compute({kind:'load',text,path:'x.csv',header:true,sep:','})).toMatchObject({truncated:false});
  expect(statistics(previewDataset('x.csv',text,true,',',true),0).count).toBe(502);
});

it('exports a dense CSV copy of sparse ARFF without losing missing values or quotes',()=>{
  const table=previewDataset('x.arff',"@attribute x numeric\n@attribute label {'a,b',b}\n@data\n{}\n{0 ?, 1 b}");
  expect(previewDataset('copy.csv',csv(table)).rows).toEqual([['0','a,b'],[null,'b']]);
  const single=previewDataset('a.csv','value\r\n""\r\n\r\n"x""y"\r\n');
  expect(previewDataset('b.csv',csv(single)).rows).toEqual([[''],[null],['x"y']]);
});

it('computes numeric spread, median and frequencies separately from invalid and absent values',()=>{
  const data=previewDataset('x.csv','n,x\n1,a\n3,b\n3,b\n5,c\n,z\nbad,y');
  data.columns[0].type='numeric';
  const stats=statistics(data,0);
  expect(stats).toMatchObject({count:6,missing:1,invalid:1,metrics:{min:1,max:5,median:3,mean:3,range:4}});
  expect(stats.metrics?.deviation).toBeCloseTo(Math.sqrt(2));
  expect(stats.frequencies[0]).toEqual(['3',2]);
});

it('previews a stack without mutating the input or accepting stale column indices',()=>{
  const data=previewDataset('x.csv','label,n\n apple ,5\napple,1\npear,\npear,3');
  const before=csv(data);
  const result=pipeline(data,[
    {op:'Drop missing',col:1,arg:''},{op:'Multiply',col:1,arg:'2'},
    {op:'Sort ascending',col:1,arg:''},{op:'Normalize',col:1,arg:''},
    {op:'Select column',col:1,arg:''}
  ]);
  expect(result.table.rows).toEqual([['0'],['0.5'],['1']]);
  expect(result.examples.length).toBeGreaterThan(0);
  expect(csv(data)).toBe(before);
  expect(()=>pipeline(result.table,[{op:'Multiply',col:1,arg:'2'}])).toThrow(/missing column/);
  expect(pipeline(data,[{op:'Trim spaces',col:0,arg:''},{op:'Filter contains',col:0,arg:'APP'},
    {op:'Group and count',col:0,arg:''}]).table.rows).toEqual([['apple','2']]);
});

it('bins constant data and includes the maximum once while excluding missing points',()=>{
  const rows=[['1','2'],['2','2'],['3',null],['4','12']];
  expect(chartPoints(rows.slice(0,3),0,1,'Histogram').map(p=>p.y)).toEqual([2]);
  const bins=chartPoints(rows,0,1,'Histogram');
  expect(bins[9].y).toBe(1);
  expect(bins.reduce((sum,p)=>sum+p.y,0)).toBe(3);
  expect(chartPoints(rows,0,1,'Scatter').map(p=>p.x)).toEqual([1,2,4]);
  expect(chartPoints(rows,0,1,'Line').map(p=>p.y)).toEqual([2,2,12]);
  expect(chartPoints(rows,0,1,'Bar').map(p=>p.label)).toEqual(['1','2','4']);
});
