import {beforeAll,it,expect} from 'vitest';
import {readFile} from 'node:fs/promises';
import {BUILTIN} from '../src/languages/builtin';
import {loadSyntax} from '../src/languages/syntaxAssets';
import {setCustomIndex,simLookup} from '../src/languages/customInfo';
import {parseCode} from '../src/languages/parser';
import {runProgram} from '../src/engine/interpreter';

beforeAll(async()=>{
  setCustomIndex(BUILTIN);
  await loadSyntax(url=>readFile(url.replace(/^\//,'')));
},20000);
function run(id:string,code:string){
  const parsed=parseCode(code,BUILTIN.find(p=>p.id===id)!);
  expect(parsed.error,code).toBeUndefined();
  const trace=runProgram(parsed.prog!,400,simLookup);
  expect(trace.filter(s=>/Skipped|not simulated/.test(s.label))).toEqual([]);
  return trace.at(-1)!;
}
it('runs R global assignments in both directions through local shadowing',()=>{
  expect(run('r','x <- 1\nsetx <- function(x) {\n  x <<- 3\n  print(x)\n}\nsetx(5)\nprint(x)\n8 ->> x\nprint(x)').output).toEqual(['5','3','8']);
});
it('runs Ruby iterations and conditional bodies',()=>{
  expect(run('ruby','i = 9\n4.times do |i|\n  unless i == 2\n    puts(i)\n  end\nend\nputs(i)').output).toEqual(['0','1','3','9']);
});
it.each(['javascript','typescript'])('deduplicates %s set members',id=>{
  const step=run(id,'const ids = new Set();\nids.add(1);\nids.add(1);\nids.add(2);');
  expect(step.memory.heap[0].items).toEqual([1,2]);
});
it.each([
 ['java','items.add(4);\nitems.add(2);\nCollections.sort(items);\nfor (int x : items) {\n System.out.println(x);\n}'],
 ['csharp','items.Add(4);\nitems.Add(2);\nitems.Sort();\nforeach (int x in items) {\n Console.WriteLine(x);\n}'],
 ['cpp','int main() {\nitems.push_back(2);\nitems.push_back(4);\nfor (const auto& x : items) {\n std::cout << x << std::endl;\n}\n}']
])('iterates %s lists in order', (id,src)=>expect(run(id,src).output).toEqual(['2','4']));

it('respects Ruby false, nil, zero and empty string in unless',()=>{
  expect(run('ruby','unless false\n puts(1)\nend\nunless nil\n puts(2)\nend\nunless 0\n puts(3)\nend\nunless ""\n puts(4)\nend').output).toEqual(['1','2']);
});
it('keeps R local bindings independent from global changes',()=>{
  expect(run('r','f <- function() {\n x <- 1\n x <<- 5\n print(x)\n}\nf()\nprint(x)').output).toEqual(['1','5']);
});

import {generate} from '../src/languages/generator';
import {grammarKind} from '../src/languages/syntax';
it.each([
 ['ruby','class Box\n  def get(x)\n    x.map { |i| i * 2 }\n  end\nend\nputs Box.new.get([2])'],
 ['java','public class Demo {\n  public static void main(String[] args) { System.out.println(42); }\n}'],
 ['csharp','using System;\nclass Demo {\n static void Main() { Console.WriteLine(42); }\n}'],
 ['typescript','const scale = (x: number) => x * 2;\nconsole.log(scale(3));'],
 ['r','fit <- stats::lm(y ~ x, data = table)\nprint(fit)'],
])('preserves valid %s compilation units as native visual blocks', (id,src)=>{
 const lang=BUILTIN.find(l=>l.id===id)!;
 if(grammarKind(lang)==='structural')return;
 const ranges=new Map();
 const parsed=parseCode(src,lang,ranges);
 expect(parsed.error).toBeUndefined();
 expect(parsed.prog![0]).toMatchObject({block:id+'.native_unit'});
 expect(ranges.size).toBe(parsed.prog!.length);
 expect(generate(parsed.prog!,lang).lines.map(x=>x.text).join('\n')).toBe(src);
 expect(runProgram(parsed.prog!,20,simLookup).every(s=>s.label.includes('Native Run'))).toBe(true);
});

import {execFileSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,unlinkSync,rmdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
it('executes regenerated TypeScript native blocks using Node',()=>{
  const lang=BUILTIN.find(l=>l.id==='typescript')!;
  const source='const twice = (n: number): number => n*2;\nconsole.log(twice(21));';
  const program=parseCode(source,lang).prog!;
  const dir=mkdtempSync(join(tmpdir(),'graft-cts-')),file=join(dir,'demo.cts');
  writeFileSync(file,generate(program,lang).lines.map(l=>l.text).join('\n'));
  try{expect(execFileSync(process.execPath,[file],{timeout:5000,encoding:'utf8'}).trim()).toBe('42');}
  finally{unlinkSync(file);rmdirSync(dir);}
});

it.each([
  ['python','xs = [4, 9]\nfor i, x in enumerate(xs):\n    print(i + x)\nprint(i)',['4','10','1']],
  ['lua','local xs = {4, 9}\ntable.insert(xs, 2, 7)\nfor k, x in pairs(xs) do\n  print(k + x)\nend',['5','9','12']],
  ['javascript','let xs = [4, 9];\nfor (const k of Object.keys(xs)) {\n console.log(k);\n}',['0','1']],
  ['typescript','enum Colour {\n Red = 3,\n Blue = 8,\n}\nconsole.log(Colour.Blue);',['8']],
  ['rust','fn main() {\nif let Some(item) = Some(4) {\n println!("{}", item);\n}\nif let Some(n) = None {\n println!("{}", n);\n}\n}',['4']],
  ['r','xs <- c(4, 9, 2)\nxs |> sum()\nprint(mean(xs))\nprint(prod(xs))',['15','5','72']],
  ['r','xs <- c(4, 9)\nd <- data.frame(a = xs)\nd$b <- 3\nprint(sum(d$a))\nprint(d$b)',['13','3']],
] as const)('runs mapped %s source without skipping blocks',(id,src,result)=>expect(run(id,src).output).toEqual(result));
it('rejects an out-of-bounds Lua insertion',()=>{
  expect(()=>run('lua','local xs = {1, 2}\ntable.insert(xs, 0, 5)')).toThrow('Invalid Lua insertion position');
});

it('keeps C++ instances separate and resolves inherited methods',()=>{
  const src='class Base { public: int n = 1; void add(int x) { n += x; } };\\nclass Counter : public Base { public: Counter() { n++; } int read() { return n; } };\\nint main() { Counter a{}; Counter b{}; a.add(5); std::cout << a.read() << std::endl; std::cout << b.n << std::endl; }'.replaceAll('\\n','\n');
  expect(run('cpp',src).output).toEqual(['7','2']);
});
it.each([
 ['java','static class Box {\n private int value = 4;\n}\nBox b = new Box();\nb.value = 7;\nSystem.out.println(b.value);'],
 ['csharp','class MainProgram {\npublic class Box {\n public int value { get; set; }\n}\npublic static void Main(string[] args) {\nBox b = new Box();\nb.value = 7;\nConsole.WriteLine(b.value);\n}\n}'],
])('reads and writes %s scalar fields',(id,src)=>expect(run(id,src).output).toEqual(['7']));

it('writes and reads a referenced C integer',()=>{
  expect(run('c','int main() {\nint n = 4;\nint *p = &n;\n*p = 8;\nprintf("%d\\n", *p);\nprintf("%d\\n", n);\n}').output).toEqual(['8','8']);
});
it('uses project text only for Python file blocks',()=>{
  const src='with open("data.txt") as f:\n    first = f.readline()\n    print(f.read())';
  const program=parseCode(src,BUILTIN.find(l=>l.id==='python')!).prog!;
  expect(()=>runProgram(program,400,simLookup)).toThrow('project text file');
  const steps=runProgram(program,400,simLookup,[],false,new Map([['data.txt','line 1\r\nline 2']]));
  expect(steps.at(-1)?.output).toEqual(['line 2']);
  expect(steps.at(-1)?.label).toBe('Close data.txt');
});

it('summarizes and plots numeric R vectors and counts factor levels',()=>{
 const src='xs <- c(4, 2, 4, 6)\nsummary(xs)\ngroup <- factor(xs)\nsummary(group)\nplot(xs)';
 const last=run('r',src);
 expect(last.output).toEqual(['Min = 2, Q1 = 3.5, Median = 4, Mean = 4, Q3 = 4.5, Max = 6','2 = 1, 4 = 2, 6 = 1']);
 expect(last.plot).toEqual([4,2,4,6]);
 const lang=BUILTIN.find(l=>l.id==='r')!;
 expect(generate(parseCode(src,lang).prog!,lang).lines.map(l=>l.text)).toContain('plot(xs)');
});
it('resolves C++ qualified values',()=>{
  expect(run('cpp','namespace data { int x = 3; }\nint main() { std::cout << data::x << std::endl; }').output).toEqual(['3']);
});

it('registers a simulation operation for every packaged idiom',()=>{
 for(const lang of BUILTIN)for(const d of lang.customBlocks??[])if(d.category==='idioms'){
   const action=simLookup(lang.id+'.'+d.id);
   expect(action?.nativeOnly,d.id).toBeFalsy();
   expect(action?.sim,d.id).toBeTruthy();
 }
});
it('keeps C pseudo-random traces repeatable',()=>{
 const src='int main() {\nprintf("%d\\n", rand());\nprintf("%d\\n", rand());\n}';
 const output=run('c',src).output;
 expect(new Set(output).size).toBe(2);
 expect(run('c',src).output).toEqual(output);
});
it('executes a default constructor and a destructor in lifetime order',()=>{
 const src='class Test { public: Test() { std::cout << 2 << std::endl; } ~Test() { std::cout << 6 << std::endl; } };\nint main() { Test box{}; std::cout << 4 << std::endl; }';
 expect(run('cpp',src).output).toEqual(['2','4','6']);
});
