import {beforeAll,expect,it} from 'vitest';
import {readFile} from 'node:fs/promises';
import {BUILTIN} from '../src/languages/builtin';
import {loadSyntax} from '../src/languages/syntaxAssets';
import {parseCode} from '../src/languages/parser';
import {cleanSavedFiles,legacyComment,withoutCommentBlocks} from '../src/languages/comments';
import {walkStmts} from '../src/types/ast';
import type {SourceFile} from '../src/languages/project';
import type {Stmt} from '../src/types';

beforeAll(()=>loadSyntax(url=>readFile(url.replace(/^\//,''))),30000);
const lang=(id:string)=>BUILTIN.find(l=>l.id===id)!;

for(const pack of BUILTIN)it(pack.id+' leaves comment-only files empty',()=>{
  const prefix=['python','ruby','r'].includes(pack.id)?'#':pack.id==='lua'?'--':'//';
  const result=parseCode(prefix+' title\r\n  '+prefix+' note\r\n',pack);
  expect(result.prog,result.error?.msg).toEqual([]);
  expect(result.report.diagnostics.length).toBeGreaterThan(0);
});

for(const [id,source] of [
  ['rust','//! DROP\n/// DROP\nfn main() { /* DROP /* nested */ end */ println!("//KEEP"); // DROP\n}'],
  ['cpp','class Test { /* DROP */ public: // DROP\n void run() { /* DROP */ puts("//KEEP"); } };'],
  ['python','# DROP\nprint("#KEEP") # DROP'],
  ['javascript','/* DROP */ const value = "https://KEEP"; // DROP'],
  ['typescript','// DROP\nexport const value: string = "https://KEEP"; /* DROP */\n// DROP\nexport type A = { x:string };'],
  ['lua','-- DROP\nprint("--KEEP") -- DROP']
])it(id+' ignores comments in nested bodies without damaging strings',()=>{
  const result=parseCode(source,lang(id));
  expect(result.prog,result.error?.msg).toBeDefined();
  const blocks=JSON.stringify(result.prog);
  expect(blocks).not.toContain('DROP');
  expect(blocks).toContain('KEEP');
});

it('removes legacy comment leaves without mutating the original project or losing adjacent code',()=>{
  const raw=(code:string):Stmt=>({kind:'custom',block:'rust.code',id:code,fields:{code},inputs:{},bodies:{}});
  const keep=raw('let url = "https://KEEP";');
  const before:Stmt[]=[raw('/// DROP'),{kind:'function',id:'fn',name:'a',params:[],body:[raw('/* DROP */'),keep]}];
  const after=withoutCommentBlocks(before);
  expect(before).toHaveLength(2);
  expect(after).toMatchObject([{kind:'function',body:[keep]}]);
  expect(withoutCommentBlocks(after)).toBe(after);
  expect(legacyComment('rust.code','// comment\u23celet x=2;')).toBe(false);
  expect(legacyComment('cpp.code','#include <vector>')).toBe(false);
  expect(legacyComment('rust.code','#[derive(Clone)]')).toBe(false);
});

const project=process.env.GRAFT_COMMENT_FIXTURE;
if(project)it('checks the selected saved project without writing it',async()=>{
  const data=JSON.parse((await readFile(project,'utf8')).replace(/^\uFEFF/,'')) as {files:SourceFile[]};
  const comments=(files:SourceFile[])=>{
    let count=0;
    for(const f of files)walkStmts(f.program,s=>{
      if(s.kind==='custom'&&s.block==='rust.code'&&s.fields.code.trim().startsWith('//'))count++;
    });
    return count;
  };
  const before=comments(data.files);
  const cleaned=cleanSavedFiles(data.files);
  expect(before).toBeGreaterThan(0);
  expect(comments(cleaned)).toBe(0);
  expect(comments(data.files)).toBe(before);
  expect(cleaned.map(f=>f.original)).toEqual(data.files.map(f=>f.original));
  console.log('Saved files',data.files.length,'comment blocks removed',before);
});
