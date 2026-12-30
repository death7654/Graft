import {expect,it} from 'vitest';
import {prepareWorkspace} from '../src/services/openWorkspace';

const defaults={name:'current',language:'python',mode:'import' as const};
const files=[{name:'main',program:[]},{name:'helper',program:[]}];
const open=(value:unknown)=>prepareWorkspace(JSON.stringify(value),defaults,['python','rust']);

it('prepares the selected tab and preserves attachment text before workspace replacement',()=>{
  const text=JSON.stringify({name:'alias',language:'rust',files,active:1,mode:'copy',
    other:[{path:'src/info.txt',text:'line\r\n',encoding:'utf8-bom'}]});
  const next=prepareWorkspace(text,defaults,['rust'],'disk-project');
  expect(next).toMatchObject({name:'disk-project',language:'rust',files,active:1,mode:'copy',
    other:[{path:'src/info.txt',text:'line\r\n',encoding:'utf8-bom',reason:'Text attachment'}]});
});

it('isolates legacy single-program documents from the previous tabs and attachments',()=>{
  const program=[{id:'p',kind:'print',value:{k:'num',v:7}}];
  expect(open({program})).toEqual({...defaults,files:[{name:'main',program}],active:0,other:[]});
});

it.each([
  {active:2},{active:-1},{mode:'other'},{language:'missing'},
  {files:[{...files[0],entry:'yes'}]},
  {files:[{...files[0],appliedSource:{text:12}}]},
  {files:[files[0],{name:'helper',program:[{kind:'invalid'}]}]},
  {other:[{path:'../outside.txt',text:''}]},
  {other:[{path:'notes.txt',text:''},{path:'Notes.txt',text:'other'}]}
])('rejects invalid project metadata or content before publication %j',invalid=>{
  expect(()=>open({files,...invalid})).toThrow();
});
