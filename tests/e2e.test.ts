import { afterAll, describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import {cleanupNativeFixture,nativeTool,missingRuntime,rustCompileMs} from './nativeTools';
import { mkdtempSync, writeFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BUILTIN } from '../src/languages/builtin';
import { generate } from '../src/languages/generator';
import { runProgram } from '../src/engine/interpreter';
import type { Expr, Stmt } from '../src/types';

const n = (v: number): Expr => ({ k: 'num', v }); const v = (x: string): Expr => ({ k: 'var', n: x }); const s = (x: string): Expr => ({ k: 'str', v: x });
const bin = (op: string, a: Expr, b: Expr): Expr => ({ k: 'bin', op, a, b });
let id = 0; const I = () => `e${++id}`;
const set = (name: string, value: Expr): Stmt => ({ id: I(), kind: 'set', name, value });
const print = (value: Expr): Stmt => ({ id: I(), kind: 'print', value });
const push = (name: string, value: Expr): Stmt => ({ id: I(), kind: 'push', name, value });
const rep = (times: Expr, body: Stmt[]): Stmt => ({ id: I(), kind: 'repeat', times, body });
const loopFor = (name: string, from: Expr, to: Expr, body: Stmt[]): Stmt => ({ id: I(), kind: 'for', name, from, to, body });
const iff = (cond: Expr, body: Stmt[], orelse?: Stmt[]): Stmt => ({ id: I(), kind: 'if', cond, body, orelse });
const whl = (cond: Expr, body: Stmt[]): Stmt => ({ id: I(), kind: 'while', cond, body });
const brk = (): Stmt => ({ id: I(), kind: 'break' }); const cont = (): Stmt => ({ id: I(), kind: 'continue' });
const chg = (name: string, value: Expr): Stmt => ({ id: I(), kind: 'change', name, value });

const dir = mkdtempSync(join(tmpdir(), 'graft-matrix-'));

const dotnetEnv={...process.env,DOTNET_CLI_TELEMETRY_OPTOUT:'1',DOTNET_NOLOGO:'1',DOTNET_CLI_HOME:dir,APPDATA:dir,LOCALAPPDATA:dir,DOTNET_CLI_USE_MSBUILD_SERVER:'0'};
// Compile against the installed runtime directly. No package restore or user configuration.
const dotnet=(args:string[])=>execFileSync('dotnet',args,{timeout:45000,env:dotnetEnv,cwd:dir,encoding:'utf8'});
function roslyn() {
  const sdks=spawnSync('dotnet',['--list-sdks'],{timeout:10000,env:dotnetEnv,encoding:'utf8'});
  if (sdks.status!==0) return;
  const sdk=Array.from(sdks.stdout.matchAll(/^(\d+\.[\w.-]+) \[(.+)\]\r?$/gm)).at(-1);
  if (!sdk || parseInt(sdk[1],10)<10) return;
  const runtime=Array.from(dotnet(['--list-runtimes']).matchAll(/^Microsoft\.NETCore\.App (\d+\.[\w.-]+) \[(.+)\]\r?$/gm)).at(-1);
  if(!runtime) throw Error('Missing .NET runtime');
  const root=join(runtime[2],runtime[1]);
  const refs=readdirSync(root).filter(n=>/^(System\..+|System|mscorlib|netstandard)\.dll$/i.test(n) && !/Native/i.test(n));
  const response=join(dir,'refs.rsp');
  writeFileSync(response,refs.map(n=>'-r:"'+join(root,n)+'"').join('\n'));
  return (file:string)=>{
    const out=file+'.dll';
    writeFileSync(file+'.runtimeconfig.json',JSON.stringify({runtimeOptions:{framework:{name:'Microsoft.NETCore.App',version:runtime[1]}}}));
    dotnet([join(sdk[2],sdk[1],'Roslyn','bincore','csc.dll'),'-nologo','-nostdlib','@'+response,'-out:'+out,file]);
    return dotnet([out]).replace(/\r\n/g,'\n');
  };
}
const runCs=roslyn();
if(!runCs)missingRuntime('csharp','dotnet SDK 10+ and runtime');
const TOOL:Record<string,string>={};
for(const {id} of BUILTIN){
  if(id==='csharp')continue;
  const cmd=nativeTool(id);
  if(cmd)TOOL[id]=cmd;
}
afterAll(()=>cleanupNativeFixture(dir));
const programs: Record<string, Stmt[]> = {
  signedRemainder: [set('dividend', n(-5)), set('divisor', n(3)), print(bin('%', v('dividend'), v('divisor')))],

  sample: [set('total', n(0)), rep(n(4), [set('total', bin('+', v('total'), n(2))), push('nums', v('total'))]), iff(bin('>', v('total'), n(5)), [print(v('total'))]),
    print({ k: 'len', a: v('nums') }), print({ k: 'idx', a: v('nums'), b: n(2) })],
  nested: [set('count', n(0)), loopFor('a', n(0), n(5), [iff(bin('==', bin('%', v('a'), n(2)), n(0)), [cont()]), loopFor('b', n(0), n(4), [iff(bin('>', v('b'), n(2)), [brk()]), chg('count', n(1)), set('last', v('b'))])]),
    print(v('count')), print(v('last'))],
  firstInNested: [set('i0', n(3)), whl(bin('>', v('i0'), n(0)), [set('inner', bin('*', v('i0'), n(10))), chg('i0', n(-1)), iff(bin('==', v('i0'), n(1)), [print(v('inner'))])]), print(v('inner'))],
  arithmetic: [set('a', n(20)), set('b', n(7)), set('c', n(3)),
    print(bin('-', v('a'), bin('-', v('b'), v('c')))), print(bin('-', bin('-', v('a'), v('b')), v('c'))), print(bin('/', v('a'), v('b'))), print(bin('%', v('a'), v('b'))),
    print(bin('*', bin('+', v('a'), v('b')), v('c'))), print(bin('+', v('a'), bin('*', v('b'), v('c')))), print(bin('/', bin('-', n(0), v('a')), v('b'))),
    print(bin('<', v('a'), bin('<', v('b'), v('c')))), print({ k: 'not', a: bin('<', v('a'), v('b')) }), print(bin('and', bin('>', v('a'), n(1)), bin('or', bin('<', v('b'), n(1)), bin('==', v('c'), n(3))))),
    print(bin('/', v('a'), bin('/', v('b'), n(2))))],
  arith: [set('a', n(20)), set('b', n(7)), set('c', n(3)), print(bin('-', v('a'), bin('-', v('b'), v('c')))), print(bin('-', bin('-', v('a'), v('b')), v('c'))), print(bin('/', v('a'), v('b'))), print(bin('%', v('a'), v('b'))), print(bin('*', bin('+', v('a'), v('b')), v('c'))), print(bin('/', v('a'), bin('/', v('b'), n(2))))],
  text: [set('name', s('graft')), print(v('name')), iff(bin('==', v('name'), s('graft')), [print(s('yes'))], [print(s('no'))]), iff(bin('!=', v('name'), s('graft')), [print(s('bad'))]), print({ k: 'len', a: v('name') })],
};


const run = (lang: string, code: string): string => {
  const f = (ext: string) => { const p = join(dir, `${lang}-${++id}.${ext}`); writeFileSync(p, code); return p; };
  if (lang==='r'||lang==='ruby'||lang==='lua'){
    const file=f({r:'R',ruby:'rb',lua:'lua'}[lang]);
    return execFileSync(TOOL[lang],lang==='r'?['--vanilla',file]:[file],{timeout:15000,encoding:'utf8'}).replace(/\r\n/g,'\n');
  }
  if (lang === 'csharp') return runCs!(f('cs'));
  if (lang === 'java') return execFileSync(TOOL.java,[f('java')],{timeout:15000}).toString().replace(/\r\n/g,'\n');
  if (lang === 'python') return execFileSync(TOOL.python, [f('py')]).toString().replace(/\r\n/g, '\n');
  if (lang === 'typescript') return execFileSync(TOOL[lang], [f('cts')]).toString().replace(/\r\n/g, '\n');
  if (lang === 'javascript') return execFileSync(TOOL[lang], [f('js')]).toString().replace(/\r\n/g, '\n');
  if (lang === 'rust') {
    const src = f('rs'), exe = src + '.exe';
    execFileSync(TOOL.rust, ['--edition=2021', '-Awarnings', '-o', exe, src],{timeout:rustCompileMs});
    return execFileSync(exe).toString().replace(/\r\n/g, '\n');
  }
  const src = f(lang === 'c' ? 'c' : 'cpp'); const exe = src + (process.platform==='win32'?'.exe':'.out');
  execFileSync(TOOL[lang], ['-std=' + (lang === 'c' ? 'c99' : 'c++17'), '-Wall', '-Werror', '-Wno-unused-variable', '-Wno-unused-but-set-variable', '-o', exe, src, ...(process.platform==='win32'?[]:['-lm'])]);
  return execFileSync(exe).toString().replace(/\r\n/g, '\n');
};

import {lessons,evaluateLesson} from '../src/components/learn/curriculum';

it.skipIf(!TOOL.r)('preserves fractional division in R',{timeout:30000},()=>{
  const code=generate([print(bin('/',n(5.5),n(2)))],BUILTIN.find(l=>l.id==='r')!).lines.map(l=>l.text).join('\n');
  expect(run('r',code+'\n').trimEnd()).toBe('2.75');
});

describe('generated code behaves like the simulator', () => {
  for(const lang of BUILTIN){
    it.skipIf(lang.id==='csharp'?!runCs:!TOOL[lang.id])('guided examples in '+lang.id,{timeout:120000},()=>{
      for(const lesson of lessons(lang).filter(l=>l.build)){
        const result=evaluateLesson(lesson,lang,4);
        expect(result.error,lesson.title).toBeUndefined();
        try{
          expect(run(lang.id,result.source!).trimEnd(),lesson.title).toBe(result.output!.join('\n'));
        }catch(e){throw Error(lesson.title+'\n'+result.source+'\n'+String(e));}
      }
    });
    it.skipIf(lang.id==='csharp'?!runCs:!TOOL[lang.id])('translation from Python and R into '+lang.id,{timeout:lang.id==='rust'?rustCompileMs+30000:60000},()=>{
      const python=parseCode('total = 0\nfor i in range(5):\n    total = total + i\nprint(total)',BUILTIN.find(l=>l.id==='python')!);
      expect(python.error).toBeUndefined();
      const original:Stmt[]=[
        ...python.prog!,
        {kind:'custom',block:'r.right_assign',id:I(),fields:{name:'dividend'},inputs:{value:n(-5)},bodies:{}},
        print(bin('%',v('dividend'),n(3)))
      ];
      const result=generate(original,lang,{hasMain:true});
      const code=result.lines.map(line=>line.text).join('\n')+'\n';
      const floor=['python','ruby','lua','r'].includes(lang.id);
      expect(run(lang.id,code).trimEnd(),code).toBe(floor?'10\n1':'10\n-2');
      expect(original.at(-2)?.kind).toBe('custom');
    });
    it.skipIf(lang.id==='csharp'?!runCs:!TOOL[lang.id])('nested cell in '+lang.id,{timeout:lang.id==='rust'?rustCompileMs+30000:60000},()=>{
      const program:Stmt[]=[
        {kind:'custom',block:lang.id+'.nested_array',id:I(),fields:{name:'grid',items:'[[1,-2],[3,4]]'},inputs:{},bodies:{}},
        print({k:'idx',a:{k:'idx',a:v('grid'),b:n(0)},b:n(1)})
      ];
      const code=generate(program,lang,{hasMain:true}).lines.map(l=>l.text).join('\n')+'\n';
      expect(run(lang.id,code).trimEnd(),code).toBe('-2');
    });
  }
  for (const [name, prog] of Object.entries(programs)) for (const lang of BUILTIN) {
    it.skipIf(lang.id==='csharp'?!runCs:!TOOL[lang.id])(`${name} in ${lang.id}`, {timeout:lang.id==='rust'?rustCompileMs+30000:60000}, () => {
      const want = (runProgram(prog,5000,undefined,[],false,undefined,undefined,lang.collections,undefined,lang.id).at(-1)?.output ?? []).join('\n');
      const g = generate(prog, lang);
      if (name === 'text' && lang.id === 'c' && g.warnings.length) { /* C cannot join text; this program only compares/prints it */ }
      const code = g.lines.map((l) => l.text).join('\n') + '\n';
      let got = ''; try { got = run(lang.id, code).trimEnd(); } catch (e) { throw new Error(`${(e as Error).message}\n--- code ---\n${code}`); }
      expect(got, code).toBe(want);
    });
  }
});

/* ---- example packs for languages that are not built in: proves the loader and templates are really data-driven ---- */
import { readFileSync } from 'node:fs';
import { validatePack } from '../src/languages/pack';
import { parseCode } from '../src/languages/parser';
for (const lang of BUILTIN.filter(l => ['lua', 'ruby'].includes(l.id))) {
  it('round-trips numeric conversions in ' + lang.id, () => {
    const render = (prog: Stmt[]) => generate(prog, lang).lines.map(l => l.text).join('\n');
    const code = render(programs.arithmetic);
    const back = parseCode(code, lang);
    expect(back.error, code).toBeUndefined();
    expect(render(back.prog!)).toBe(code);
    expect(runProgram(back.prog!, 5000).at(-1)?.output).toEqual(runProgram(programs.arithmetic, 5000).at(-1)?.output);
  });
}
describe('example language packs', () => {
  for (const id of ['lua', 'rust']) {
    const r = validatePack(JSON.parse(readFileSync(`examples/language-packs/${id}.json`, 'utf8')));
    it(`${id} is valid`, () => { expect(r.errors).toEqual([]); });
    const lang = r.pack!;
    for (const name of id === 'lua' ? ['sample', 'firstInNested', 'arith'] : ['sample', 'nested', 'firstInNested', 'arithmetic']) {
      const prog=programs[name];
      const render=()=>generate(prog,lang).lines.map(l=>l.text).join('\n')+'\n';
      it(name+' in '+id+': reads back',()=>{
        const code=render();
        const back=parseCode(code,lang);
        expect(back.error,code).toBeUndefined();
        expect(generate(back.prog!,lang).lines.map(l=>l.text).join('\n')+'\n').toBe(code);
      });
      it.skipIf(!TOOL[id])(name+' in '+id+': runs like the simulator',{timeout:id==='rust'?rustCompileMs+30000:60000},()=>{
        const code=render();
        const want=(runProgram(prog,5000).at(-1)?.output??[]).join('\n');
        expect(run(id,code).trimEnd(),code).toBe(want);
      });
    }
  }
});
