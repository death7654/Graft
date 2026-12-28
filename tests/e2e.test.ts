import { describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
const has = (cmd: string) => { try { return spawnSync(cmd, [cmd==='lua'?'-v':'--version'], {timeout: 5000}).status === 0; } catch { return false; } };
const TOOL: Record<string, string> = { lua:'lua',ruby:'ruby',r:'Rscript',java:process.env.GRAFT_JAVA ?? (process.env.JAVA_HOME?join(process.env.JAVA_HOME,'bin','java'):'java'), csharp:'dotnet', python: has('python3') ? 'python3' : 'python', javascript: 'node', typescript: 'node', rust: 'rustc', c: 'gcc', cpp: 'g++' };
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
const available=new Set(Object.keys(TOOL).filter(id=>id==='csharp'?!!runCs:has(TOOL[id])));
const programs: Record<string, Stmt[]> = {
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
  if (lang === 'typescript') return execFileSync('node', [f('cts')]).toString().replace(/\r\n/g, '\n');
  if (lang === 'javascript') return execFileSync('node', [f('js')]).toString().replace(/\r\n/g, '\n');
  if (lang === 'rust') {
    const src = f('rs'), exe = src + '.exe';
    execFileSync('rustc', ['--edition=2021', '-Awarnings', '-o', exe, src]);
    return execFileSync(exe).toString().replace(/\r\n/g, '\n');
  }
  const src = f(lang === 'c' ? 'c' : 'cpp'); const exe = src + '.out';
  execFileSync(lang === 'c' ? 'gcc' : 'g++', ['-std=' + (lang === 'c' ? 'c99' : 'c++17'), '-Wall', '-Werror', '-Wno-unused-variable', '-Wno-unused-but-set-variable', '-o', exe, src, '-lm']);
  return execFileSync(exe).toString().replace(/\r\n/g, '\n');
};

describe('generated code behaves like the simulator', () => {
  for (const [name, prog] of Object.entries(programs)) for (const lang of BUILTIN) {
    it.skipIf(!available.has(lang.id))(`${name} in ${lang.id}`, {timeout:60000}, () => {
      const want = (runProgram(prog, 5000).at(-1)?.output ?? []).join('\n');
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
const bins: Record<string, string | undefined> = { lua: ['lua5.4', 'lua'].find(has), rust: has('rustc') ? 'rustc' : undefined };
describe('example language packs', () => {
  for (const id of ['lua', 'rust']) {
    const r = validatePack(JSON.parse(readFileSync(`examples/language-packs/${id}.json`, 'utf8')));
    it(`${id} is valid`, () => { expect(r.errors).toEqual([]); });
    const lang = r.pack!;
    for (const name of id === 'lua' ? ['sample', 'firstInNested', 'arith'] : ['sample', 'nested', 'firstInNested', 'arithmetic']) {
      it(`${name} in ${id}: runs like the simulator and reads back`, () => {
        const prog = programs[name]; const g = generate(prog, lang); const code = g.lines.map((l) => l.text).join('\n') + '\n';
        const back = parseCode(code, lang); expect(back.error, code).toBeUndefined();
        const again = generate(back.prog!, lang).lines.map((l) => l.text).join('\n') + '\n'; expect(again).toBe(code);
        if (!bins[id]) return;
        const want = (runProgram(prog, 5000).at(-1)?.output ?? []).join('\n'); const f = join(dir, `x${++id_}.${lang.fileExtension}`); writeFileSync(f, code);
        const got = id === 'lua' ? execFileSync(bins.lua!, [f]).toString() : (execFileSync(bins.rust!, ['-o', f + '.bin', '--edition', '2021', f]), execFileSync(f + '.bin').toString());
        expect(got.replace(/\r\n/g, '\n').trimEnd(), code).toBe(want);
      });
    }
  }
});
let id_ = 0;
