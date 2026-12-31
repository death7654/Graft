// @vitest-environment jsdom
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {expect,it} from 'vitest';
import type {Stmt,Expr} from '../src/types';
import {Comparison} from '../src/components/lab/StudioLab';
import {BUILTIN} from '../src/languages/builtin';
import {generate} from '../src/languages/generator';
import {translationIssues} from '../src/languages/translation';

const pack=(id:string)=>BUILTIN.find(l=>l.id===id)!;
const py=pack('python'),js=pack('javascript');
const n=(v:number):Expr=>({k:'num',v});
const print=(id:string,value:Expr):Stmt=>({id,kind:'print',value});
const mod=(a:number,b:number):Expr=>({k:'bin',op:'%',a:n(a),b:n(b)});
const examples=[print('a',mod(-5,3)),print('b',mod(5,-3)),print('c',mod(5,3)),print('d',mod(-6,3))];

it('groups signed remainder differences for every directed language pair',()=>{
  const floor=new Set(['python','ruby','lua','r']);
  for(const source of BUILTIN)for(const target of BUILTIN){
    const issues=translationIssues(examples,source,target);
    if(floor.has(source.id)===floor.has(target.id))expect(issues).toEqual([]);
    else expect(issues).toMatchObject([{code:'remainder',ids:['a','b']}]);
  }
});
it('locates nested unsupported values and distinguishes local and external calls',()=>{
  const program:Stmt[]=[
    {kind:'function',name:'localFn',id:'fn',params:[],body:[]},
    print('x',{k:'call',name:'localFn',args:[]}),
    print('y',{k:'call',name:'external',args:[{k:'custom',block:'python.missing',fields:{},inputs:{}}]}),
    print('z',mod(1,0))];
  expect(translationIssues(program,py,js).map(i=>i.code)).toEqual(['unsupported:python.missing','zero','external:external']);
});
it('keeps R assignment provenance through nested target lowering',()=>{
  const program:Stmt[]=[{kind:'if',id:'test',cond:n(1),body:[],orelse:[
    {kind:'custom',block:'r.right_assign',id:'r1',fields:{name:'answer'},inputs:{value:n(4)},bodies:{}}
  ]}];
  expect(generate(program,py).lines.find(l=>l.blockId==='r1')?.text).toContain('answer = 4');
  expect(generate(program,pack('r')).lines.find(l=>l.blockId==='r1')?.text).toContain('4 -> answer');
  expect(translationIssues(program,pack('r'),py)).toEqual([]);
});
it('links repeated findings in both previews and hides substituted values',()=>{
  Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});
  const host=document.createElement('div'),root=createRoot(host);
  try{
    const program=[...examples,print('bad',{k:'custom',block:'python.missing',fields:{},inputs:{}})];
    act(()=>root.render(<Comparison program={program} lang={py} langs={[py,js]}/>));
    const button=Array.from(host.querySelectorAll('button')).find(b=>b.textContent?.includes('remainder'))!;
    act(()=>button.click());
    expect(host.querySelectorAll('[data-selected=true]')).toHaveLength(2);
    expect(host.querySelectorAll('pre')[1].textContent).toContain('[Translation unavailable]');
    const first=host.querySelector('[data-selected=true]');
    act(()=>button.click());
    expect(host.querySelector('[data-selected=true]')).not.toBe(first);
  }finally{act(()=>root.unmount());}
});
