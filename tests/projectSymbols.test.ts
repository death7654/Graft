import {expect,it} from 'vitest';
import {BUILTIN} from '../src/languages/builtin';
import {identifierAt,projectSymbols} from '../src/languages/projectSymbols';
import {completionIndex,suggest} from '../src/languages/complete';
import {resolveModules,type SourceFile} from '../src/languages/project';
import type {Stmt} from '../src/types';

const cpp=BUILTIN.find(l=>l.id==='cpp')!;
const fn=(id:string,...params:string[]):Stmt=>({kind:'function',id,name:'scale',params,body:[]});
const namespace=(space:string,body:Stmt[]):Stmt=>({
  kind:'custom',block:'cpp.namespace',fields:{space},bodies:{body},inputs:{},id:space
});

it('retains every overload and refreshes file positions when programs are reused',()=>{
  const a={name:'one',program:[fn('a','x'),fn('b','x','y')]};
  const b={name:'two',program:[fn('c')]};
  expect(projectSymbols([a,b]).names.get('scale')?.map(d=>d.block)).toEqual(['a','b','c']);
  expect(projectSymbols([b,a]).names.get('scale')?.map(d=>d.file)).toEqual([0,1,1]);
  expect(projectSymbols([{...a,program:[]}]).names.has('scale')).toBe(false);
});

it('navigates a qualified name from inside the word and ignores strings, comments and receivers',()=>{
  expect(identifierAt('math::detail::scale(x)',16,cpp)).toBe('math::detail::scale');
  for(const text of ['"scale"','// scale','object.scale','ptr->scale']){
    expect(identifierAt(text,text.indexOf('scale')+2,cpp)).toBeUndefined();
  }
});

it('completes nested namespaces and project includes without duplicating call parentheses',()=>{
  const files:SourceFile[]=[{name:'app',program:[namespace('math',[namespace('detail',[fn('id','x')])])],
    original:{path:'demo/src/main.cpp',text:''}}];
  const symbols=projectSymbols(files,[{path:'demo\\include\\math.hpp'}]);
  expect(symbols.names.get('math::detail::scale')?.[0].block).toBe('id');
  expect(symbols.names.has('scale')).toBe(false);
  const index=completionIndex(resolveModules(files,0),[],cpp.id,symbols);
  const prefix='math::detail::sca';
  expect(suggest(prefix+'(x)',prefix.length,cpp,false,index).items[0].insert).toBe('scale');
  const include='#include "inc';
  expect(suggest(include,include.length,cpp,false,index).items[0].insert).toBe('include/math.hpp');
});
