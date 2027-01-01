import {expect,it} from 'vitest';
import {DefinitionCatalog} from '../src/analysis/definitionCatalog';

it('reuses records across revisions without retaining old file positions or removed files',()=>{
  const catalog=new DefinitionCatalog();
  const a={id:1,path:'a.cpp',original:true};
  const b={id:2,path:'b.cpp',original:true};
  const finish=(revision:number,files:typeof a[])=>catalog.handle({kind:'finish',files,revision,other:[]});
  catalog.handle({kind:'update',revision:1,changes:[a,b].map(({id})=>({
    id,program:[{kind:'function' as const,id:String(id),name:'run',params:[],body:[]}]
  }))});
  expect(finish(1,[a,b]).table?.names.get('run')?.length).toBe(2);
  expect(finish(2,[{...b,path:'new.cpp'},a]).table?.names.get('run')?.[0])
    .toMatchObject({block:'2',file:0,path:'new.cpp'});
  expect(finish(3,[a]).table?.names.get('run')?.length).toBe(1);
  expect(()=>finish(4,[b])).toThrow('Missing declaration batch');
});
