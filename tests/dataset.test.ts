import {it,expect} from 'vitest';
import {previewDataset} from '../src/services/dataset';
import {nativeInputs,sourceTree} from '../src/languages/sourceTree';
import {readable} from '../src/languages/importProject';

it('reads quoted CSV, newlines, BOM, empty values and escaped quotes',()=>{
  const d=previewDataset('data.CSV','\uFEFFname,age\r\n"a,\n""b""",20\r\nc,\r\n');
  expect(d.rows).toEqual([['a,\n"b"', '20'],['c',null]]);
  expect(d.columns[1]).toMatchObject({name:'age',type:'numeric'});
  expect(previewDataset('x.tsv','a\tb',false).rows).toEqual([['a','b']]);
  expect(previewDataset('x.csv','a;b\n1;2',true,';').rows).toEqual([['1','2']]);
});
it('reads ARFF metadata, comments, missing values, sparse defaults and quoted literals',()=>{
  const d=previewDataset('x.arff',String.raw`% test
@relation 'demo set'
@attribute "first col" numeric
@attribute category {'a,b',other}
@attribute note string
@data
2,other,'yes % indeed' % comment
{2 '?'}
{0 ?, 1 'a,b', 2 'x,y'}
`);
  expect(d.relation).toBe('demo set');
  expect(d.columns[0].name).toBe('first col');
  expect(d.rows).toEqual([['2','other','yes % indeed'],['0','a,b','?'],[null,'a,b','x,y']]);
});
it('reports malformed data without changing the input',()=>{
  expect(()=>previewDataset('x.csv','a,b\n1')).toThrow(/Row 1/);
  expect(()=>previewDataset('x.csv','a\n"x')).toThrow(/Unclosed/);
  expect(()=>previewDataset('x.arff','@attribute x numeric\n@data\n{1 3}')).toThrow(/index/);
});
it('stages full datasets once for generated and imported programs',()=>{
  expect(readable('demo/data/set.ARFF',100)).toBe(true);
  const text='number\n'+'3\n'.repeat(600);
  const d=previewDataset('x.csv',text);
  expect(d.truncated).toBe(true);
  expect(d.rows).toHaveLength(500);
  const sources=sourceTree([],['main.py','data/x.csv','data/set.arff'].map(path=>({path:'demo/'+path,text,reason:''})));
  for(const selected of [undefined,sources[0]]){
    expect(nativeInputs('python',sources,undefined,selected,[]).attachments).toEqual([
      {name:'data/x.csv',content:text},{name:'data/set.arff',content:text}
    ]);
  }
});
