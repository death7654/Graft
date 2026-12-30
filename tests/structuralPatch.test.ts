import {beforeAll,expect,it} from 'vitest';
import {readFile} from 'node:fs/promises';
import {loadSyntax} from '../src/languages/syntaxAssets';
import {BUILTIN} from '../src/languages/builtin';
import {parseCode} from '../src/languages/dynamic';
import {reviewSource,patchSource} from '../src/languages/patch';
import {generate} from '../src/languages/generator';
import type {Stmt} from '../src/types';

const python=BUILTIN.find(lang=>lang.id==='python')!;
beforeAll(async()=>{
  await loadSyntax(async url=>new Uint8Array(await readFile(url.replace(/^\//,''))),new Set(['python']));
},30000);
function program(text:string){
  const parsed=parseCode(text,python);
  if(!parsed.prog)throw Error(parsed.error?.msg??'Expected Python statements');
  return parsed.prog;
}
function review(text:string,edited:Stmt[]){
  return reviewSource({text,path:'demo.py',encoding:'utf8-bom'},edited,python,python,generate(edited,python).lines);
}
const print=(n:number):Stmt=>({kind:'print',id:'new-'+n,value:{k:'num',v:n}});

it('inserts around unchanged statements without reformatting comments or CRLF',()=>{
  const text='# \u03bb\r\nprint( 1 ) # keep\r\n\r\n# second\r\nprint(2)\r\n';
  const [one,two]=program(text);
  const plan=review(text,[one,print(3),two,print(4)]);
  expect(plan.generated).toBeUndefined();
  expect(plan.text).toBe('# \u03bb\r\nprint( 1 ) # keep\r\nprint(3)\r\n\r\n# second\r\nprint(2)\r\nprint(4)\r\n');
  expect(plan.patches.map(p=>p.original)).toEqual(['','']);
  expect(plan.encoding).toBe('utf8-bom');
});

it('preserves an unterminated last line and uses the preceding line ending',()=>{
  const text='# original\r\nprint(1)';
  const plan=review(text,[...program(text),print(2)]);
  expect(plan.generated).toBeUndefined();
  expect(plan.text).toBe(text+'\r\nprint(2)');
  expect(plan.patches[0]).toMatchObject({start:text.length,end:text.length,line:2,column:9});
});

it('reuses the local indentation inside a function and leaves the caller alone',()=>{
  const text='def hello():\n  print(1)\n\nhello()\n';
  const edited=program(text);
  const fn=edited.find(s=>s.kind==='function');
  if(fn?.kind!=='function')throw Error('Missing function');
  fn.body.push(print(2));
  const plan=review(text,edited);
  expect(plan.generated).toBeUndefined();
  expect(plan.text).toBe(text.replace('  print(1)\n','  print(1)\n  print(2)\n'));
});

it('removes only the selected physical statement line',()=>{
  const text='print(1)\n# keep this\nprint(2)\nprint(3)\n';
  const [a,,c]=program(text);
  const plan=review(text,[a,c]);
  expect(plan.text).toBe(text.replace('print(2)\n',''));
  expect(plan.patches).toMatchObject([{line:3,column:1,original:'print(2)\n',replacement:''}]);
});

it('falls back for comment loss, ambiguous siblings and untrusted generated rows',()=>{
  const annotated='print(1) # important\nprint(2)\n';
  expect(review(annotated,program(annotated).slice(1)).generated?.original).toBe(annotated);
  expect(review(annotated,program(annotated).slice(1)).generated?.reason).toMatch(/Original line 1.*comment/);
  const repeated='print(1)\nprint(1)\n';
  expect(review(repeated,program(repeated).slice(1)).generated?.original).toBe(repeated);
  expect(review(repeated,program(repeated).slice(1)).generated?.reason).toMatch(/Original line 1.*unique match/);
  const text='print(1)';
  const edited=[...program(text),print(9)];
  const wrong=reviewSource({path:'x.py',text},edited,python,python,[{blockId:'new-9',text:'print(8)'}]);
  expect(wrong.generated?.original).toBe(text);
  const missing=reviewSource({path:'x.py',text},edited,python,python,[{text:'print(9)'}]);
  expect(missing.generated?.original).toBe(text);
});

it('combines a function rename, nested insertion and caller rename without reprinting the file',()=>{
  const source='# keep\r\ndef greet():\r\n  print( 1 )\r\n\r\ngreet() # call\r\n';
  const edited=program(source);
  const fn=edited.find(s=>s.kind==='function');
  const call=edited.find(s=>s.kind==='invoke');
  if(!fn||!call)throw Error('Expected a function and its invocation');
  fn.name='welcome';
  fn.body.push(print(9));
  call.name='welcome';
  const plan=review(source,edited);
  expect(plan.generated).toBeUndefined();
  expect(plan.text).toBe('# keep\r\ndef welcome():\r\n  print( 1 )\r\n  print(9)\r\n\r\nwelcome() # call\r\n');
  expect(plan.patches).toHaveLength(3);
});

it('preserves the statement around a changed expression shape',()=>{
  const source='print(  2  ) # keep this exact spacing\n';
  const edited=program(source);
  const stmt=edited[0];
  if(stmt.kind!=='print')throw Error('Expected print');
  stmt.value={k:'bin',op:'+',a:{k:'num',v:2},b:{k:'num',v:3}};
  const plan=review(source,edited);
  expect(plan.generated).toBeUndefined();
  expect(plan.patches).toMatchObject([{original:'2',line:1,column:9}]);
  expect(plan.text).toBe('print(  2 + 3  ) # keep this exact spacing\n');
});

it('inserts a whole conditional and preserves the existing file line endings',()=>{
  const source='# top\r\nprint(1)\r\n';
  const edited=program(source);
  const conditional=program('if x > 0:\n    print(3)\n')[0];
  if(conditional.kind!=='if')throw Error('Expected if');
  conditional.id='added-if';
  conditional.body=[print(3)];
  edited.push(conditional);
  const plan=review(source,edited);
  expect(plan.generated).toBeUndefined();
  expect(plan.text.startsWith(source+'if ')).toBe(true);
  expect(plan.text).toContain('\r\n'+python.indent+'print(3)\r\n');
  expect(plan.patches).toHaveLength(1);
});

it('removes complete blocks but declines to erase comments inside them',()=>{
  const text='print(1)\nif x > 0:\n    print(2)\nprint(3)\n';
  for(const commented of [false,true]){
    const source=commented?text.replace('print(2)','print(2) # important'):text;
    const edited=program(source).filter(s=>s.kind!=='if');
    const plan=review(source,edited);
    if(commented)expect(plan.generated?.original).toBe(source);
    else{
      expect(plan.generated).toBeUndefined();
      expect(plan.text).toBe('print(1)\nprint(3)\n');
      expect(plan.patches[0].original).toBe('if x > 0:\n    print(2)\n');
    }
  }
});

it('never publishes a partial rename when the generated insertion is wrong',()=>{
  const text='def greet():\n    print(1)\n\ngreet()\n';
  const edited=program(text);
  const fn=edited.find(s=>s.kind==='function');
  if(!fn)throw Error('Expected a function');
  fn.name='changed';
  fn.body.push(print(9));
  const lines=generate(edited,python).lines.map(row=>row.blockId==='new-9'?{...row,text:'print(8)'}:row);
  const plan=reviewSource({text,path:'demo.py'},edited,python,python,lines);
  expect(plan.generated?.original).toBe(text);
  expect(plan.patches).toHaveLength(0);
});

it('moves inline comments and original formatting with their statements',()=>{
  const source='print( 1 )  # first\r\nprint(2) # second';
  const edited=program(source).reverse();
  expect(()=>patchSource(source,edited,python)).toThrow();
  const plan=review(source,edited);
  expect(plan.generated).toBeUndefined();
  expect(plan.text).toBe('print(2) # second\r\nprint( 1 )  # first');
  expect(plan.patches.map(p=>[p.line,p.fromLine])).toEqual([[1,2],[2,1]]);
});

it('rotates statements within a function without rewriting its caller or blank lines',()=>{
  const source='def run():\n  print(1) # a\n\n  print(2) # b\n  print(3) # c\n\nrun()\n';
  const edited=program(source);
  const fn=edited.find(s=>s.kind==='function');
  if(!fn)throw Error('Expected a function');
  fn.body.push(fn.body.shift()!);
  const plan=review(source,edited);
  expect(plan.generated).toBeUndefined();
  expect(plan.text).toBe('def run():\n  print(2) # b\n\n  print(3) # c\n  print(1) # a\n\nrun()\n');
  expect(plan.patches.map(p=>p.fromLine)).toEqual([4,5,2]);
});

it('distinguishes repeated headers by the complete subtrees being moved',()=>{
  const first='if ready:\n    print(1) # first\n';
  const second='if ready:\n    print(2) # second\n';
  const source=first+second;
  const plan=review(source,program(source).reverse());
  expect(plan.generated).toBeUndefined();
  expect(plan.text).toBe(second+first);
  expect(plan.patches.map(p=>p.fromLine)).toEqual([3,1]);
});

it('moves complete multiline statements and preserves an unterminated last line',()=>{
  const source='if ready:\r\n  print(1) # inner\r\nprint(2)';
  const plan=review(source,program(source).reverse());
  expect(plan.generated).toBeUndefined();
  expect(plan.text).toBe('print(2)\r\nif ready:\r\n  print(1) # inner');
});

it('declines moves across standalone comments or between indistinguishable duplicates',()=>{
  for(const source of ['print(1)\n# belongs to the next line\nprint(2)\n',
    'print(1) # a\nprint(1) # b\nprint(2)\n']){
    const plan=review(source,program(source).reverse());
    expect(plan.generated?.original).toBe(source);
    expect(plan.patches).toEqual([]);
  }
});

it('moves a statement into a conditional with its exact inline comment and new indentation',()=>{
  const source='print( 8 )  # eight\r\nif ready:\r\n  print(1)\r\n';
  const [moved,branch]=program(source);
  if(branch.kind!=='if')throw Error('Expected conditional');
  branch.body.unshift(moved);
  const plan=review(source,[branch]);
  expect(plan.generated).toBeUndefined();
  expect(plan.text).toBe('if ready:\r\n  print( 8 )  # eight\r\n  print(1)\r\n');
  expect(plan.patches.find(p=>p.movedFrom)?.movedFrom).toEqual([1]);
  expect(plan.patches.find(p=>p.movedTo)?.movedTo).toBe(3);
});

it('finds a later source when the destination comes first and keeps the final line unterminated',()=>{
  const source='if ready:\r\n    print(1)\r\nprint( 2 ) # two';
  const [branch,moved]=program(source);
  if(branch.kind!=='if')throw Error('Expected conditional');
  branch.body.push(moved);
  const plan=review(source,[branch]);
  expect(plan.generated).toBeUndefined();
  expect(plan.text).toBe('if ready:\r\n    print(1)\r\n    print( 2 ) # two');
});

it('moves a statement out of a conditional at the end of an unterminated file',()=>{
  const source='if ready:\n  print(1)\n  print( 2 ) # two';
  const [branch]=program(source);
  if(branch.kind!=='if')throw Error('Expected conditional');
  const moved=branch.body.pop()!;
  const plan=review(source,[branch,moved]);
  expect(plan.generated).toBeUndefined();
  expect(plan.patches.some(p=>p.movedTo==='end')).toBe(true);
  expect(plan.text).toBe('if ready:\n  print(1)\nprint( 2 ) # two');
});

it('moves multiple statements within one function without connecting it to the caller',()=>{
  const source='def work():\n  print( 2 ) # first\n  print( 3 ) # second\n  if ready:\n    print(4)\n\nwork()\n';
  const edited=program(source);
  const fn=edited.find(stmt=>stmt.kind==='function');
  if(!fn)throw Error('Expected function');
  const moved=fn.body.splice(0,2);
  const branch=fn.body[0];
  if(branch.kind!=='if')throw Error('Expected conditional');
  branch.body.push(...moved);
  const plan=review(source,edited);
  expect(plan.generated).toBeUndefined();
  expect(plan.text).toBe('def work():\n  if ready:\n    print(4)\n    print( 2 ) # first\n    print( 3 ) # second\n\nwork()\n');
  expect(plan.patches.find(p=>p.movedFrom)?.movedFrom).toEqual([2,3]);
});

it('declines to transfer a source line between disconnected functions',()=>{
  const source='def first():\n  print(1)\n  print(2)\n\ndef second():\n  print(3)\n';
  const edited=program(source);
  const [a,b]=edited;
  if(a.kind!=='function'||b.kind!=='function')throw Error('Expected functions');
  b.body.push(a.body.pop()!);
  const plan=review(source,edited);
  expect(plan.generated?.original).toBe(source);
  expect(plan.patches).toHaveLength(0);
});

it('declines a cross-body move whose preceding comment could be detached',()=>{
  const source='# explanation\nprint(8)\nif ready:\n  print(1)\n';
  const [moved,branch]=program(source);
  if(branch.kind!=='if')throw Error('Expected conditional');
  branch.body.push(moved);
  expect(review(source,[branch]).generated?.original).toBe(source);
});

it('protects the leading comment of the destination statement',()=>{
  const source='print(8)\nif ready:\n  # explanation\n  print(1)\n';
  const [moved,branch]=program(source);
  if(branch.kind!=='if')throw Error('Expected conditional');
  branch.body.unshift(moved);
  expect(review(source,[branch]).generated?.original).toBe(source);
});

it('folds an operand edit into a moved conditional without overlapping patches',()=>{
  const source='if ready:\r\n  print( 1 ) # inner\r\nprint(2) # outer';
  const [branch,other]=program(source);
  if(branch.kind!=='if')throw Error('Expected conditional');
  const inner=branch.body[0];
  if(inner.kind!=='print')throw Error('Expected print');
  inner.value={k:'num',v:123};
  const plan=review(source,[other,branch]);
  expect(plan.generated).toBeUndefined();
  expect(plan.text).toBe('print(2) # outer\r\nif ready:\r\n  print( 123 ) # inner');
  expect(plan.patches.map(p=>p.fromLine)).toEqual([3,1]);
});

it('moves a branch and reorders its children with their comments',()=>{
  const source='print(0)\nif ready:\n  print(1) # one\n  print(2) # two\n';
  const [other,branch]=program(source);
  if(branch.kind!=='if')throw Error('Expected conditional');
  branch.body.reverse();
  const plan=review(source,[branch,other]);
  expect(plan.text).toBe('if ready:\n  print(2) # two\n  print(1) # one\nprint(0)\n');
  expect(plan.patches).toHaveLength(2);
});

it('renders new statements inside a moved branch at the original indentation',()=>{
  const source='if ready:\n  print( 1 ) # keep\nprint(2)\n';
  const [branch,other]=program(source);
  if(branch.kind!=='if')throw Error('Expected conditional');
  branch.body.push(print(3));
  const plan=review(source,[other,branch]);
  expect(plan.text).toBe('print(2)\nif ready:\n  print( 1 ) # keep\n  print(3)\n');
  expect(plan.patches).toHaveLength(2);
});

it('keeps a fixed middle branch editable during a surrounding swap',()=>{
  const source='print(1)\nif ready:\n  print(2) # middle\nprint(3)\n';
  const edited=program(source).reverse();
  const branch=edited[1];
  if(branch.kind!=='if')throw Error('Expected conditional');
  branch.body[0]=print(9);
  expect(review(source,edited).text).toBe('print(3)\nif ready:\n  print(9) # middle\nprint(1)\n');
});

it('declines a moved branch that would discard a commented child',()=>{
  const source='if ready:\n  print(1)\n  print(2) # preserve\nprint(3)\n';
  const [branch,other]=program(source);
  if(branch.kind!=='if')throw Error('Expected conditional');
  branch.body.pop();
  expect(review(source,[other,branch]).generated?.original).toBe(source);
});

it('moves a complete branch into a loop with relative indentation and comments',()=>{
  const source='if ready:\r\n  print( 1 ) # first\r\n  # second\r\n  print(2)\r\nwhile active:\r\n    print(3)\r\n';
  const [branch,loop]=program(source);
  if(loop.kind!=='while')throw Error('Expected loop');
  loop.body.push(branch);
  const plan=review(source,[loop]);
  expect(plan.generated).toBeUndefined();
  expect(plan.text).toBe('while active:\r\n    print(3)\r\n    if ready:\r\n      print( 1 ) # first\r\n      # second\r\n      print(2)\r\n');
  expect(plan.patches.find(p=>p.movedFrom)?.movedFrom).toEqual([1]);
});

it('lifts a nested loop to file scope without adding a final newline',()=>{
  const source='if ready:\n  print(0)\n  while active:\n    print( 1 ) # kept';
  const [branch]=program(source);
  if(branch.kind!=='if')throw Error('Expected branch');
  const loop=branch.body.pop()!;
  const plan=review(source,[branch,loop]);
  expect(plan.generated).toBeUndefined();
  expect(plan.text).toBe('if ready:\n  print(0)\nwhile active:\n  print( 1 ) # kept');
});

it('transfers a group to an earlier sibling body without reformatting it',()=>{
  const source='if left:\n  print(0)\nif right:\n  print(1)\n  while active:\n    print( 2 ) # keep\n';
  const edited=program(source);
  const [left,right]=edited;
  if(left.kind!=='if'||right.kind!=='if')throw Error('Expected branches');
  left.body.push(right.body.pop()!);
  const plan=review(source,edited);
  expect(plan.generated).toBeUndefined();
  expect(plan.text).toBe('if left:\n  print(0)\n  while active:\n    print( 2 ) # keep\nif right:\n  print(1)\n');
});

it('declines a container transfer between function threads even without comments',()=>{
  const source='def first():\n  print(1)\n  if ready:\n    print(2)\n\ndef second():\n  print(3)\n';
  const edited=program(source);
  const [a,b]=edited;
  if(a.kind!=='function'||b.kind!=='function')throw Error('Expected functions');
  b.body.push(a.body.pop()!);
  expect(review(source,edited).generated?.original).toBe(source);
});

it('declines moving a conditional containing a loop jump',()=>{
  const source='while active:\n  print(1)\n  if ready:\n    break\nwhile waiting:\n  print(2)\n';
  const edited=program(source);
  const [a,b]=edited;
  if(a.kind!=='while'||b.kind!=='while')throw Error('Expected loops');
  b.body.push(a.body.pop()!);
  expect(review(source,edited).generated?.original).toBe(source);
});

it('patches only the changed factor and preserves grouping and surrounding whitespace',()=>{
  const source='print(  7   *   2  ) # keep\r\n';
  const edited=program(source);
  const stmt=edited[0];
  if(stmt.kind!=='print'||stmt.value.k!=='bin')throw Error('Expected product');
  stmt.value.b={k:'bin',op:'+',a:{k:'num',v:2},b:{k:'num',v:3}};
  const result=review(source,edited);
  expect(result.generated).toBeUndefined();
  expect(result.patches).toMatchObject([{original:'2',replacement:'(2 + 3)'}]);
  expect(result.text).toBe('print(  7   *   (2 + 3)  ) # keep\r\n');
});

it('preserves the first of two identical arguments when expanding the second',()=>{
  const source='print( combine( 4 ,   4 ) ) # original\n';
  const edited=program(source);
  const stmt=edited[0];
  if(stmt.kind!=='print'||stmt.value.k!=='call')throw Error('Expected call');
  stmt.value.args[1]={k:'bin',op:'+',a:{k:'num',v:4},b:{k:'num',v:5}};
  const result=review(source,edited);
  expect(result.generated).toBeUndefined();
  expect(result.patches).toMatchObject([{start:source.lastIndexOf('4'),original:'4'}]);
  expect(result.text).toBe('print( combine( 4 ,   4 + 5 ) ) # original\n');
});

it('edits a condition and body independently without regenerating the control flow',()=>{
  const source='if ready:\n  print( 1 ) # body\n';
  const edited=program(source);
  const branch=edited[0];
  if(branch.kind!=='if')throw Error('Expected conditional');
  branch.cond={k:'bin',op:'>',a:{k:'var',n:'total'},b:{k:'num',v:2}};
  branch.body[0]=print(8);
  const result=review(source,edited);
  expect(result.generated).toBeUndefined();
  expect(result.text).toBe('if total > 2:\n  print( 8 ) # body\n');
  expect(result.patches.map(p=>p.original)).toEqual(['ready','1']);
});

it('rejects stale generated operands without publishing a partial nested edit',()=>{
  const source='print( 2 * 3 )\n';
  const edited=program(source);
  const stale=generate(edited,python).lines;
  const stmt=edited[0];
  if(stmt.kind!=='print'||stmt.value.k!=='bin')throw Error('Expected product');
  stmt.value.b={k:'bin',op:'+',a:{k:'num',v:3},b:{k:'num',v:4}};
  const result=reviewSource({text:source,path:'demo.py'},edited,python,python,stale);
  expect(result.generated?.original).toBe(source);
  expect(result.patches).toEqual([]);
});

it('keeps both assignment comments when inserting between edited siblings',()=>{
  const text='x  = 1  # first\r\ny =  2 # second\r\n';
  const [x,y]=program('x = 11\ny = 22\n');
  const plan=review(text,[x,print(7),y]);
  expect(plan.generated).toBeUndefined();
  expect(plan.text).toBe('x  = 11  # first\r\nprint(7)\r\ny =  22 # second\r\n');
  expect(plan.patches.map(p=>p.original)).toEqual(['1','','2']);
});

it('combines nested edits and deletion without regenerating the branch',()=>{
  const text='if x:\n    a  = 1 # keep\n    print(8)\n    b =  2\n';
  const plan=review(text,program('if x:\n    a = 10\n    b = 20\n'));
  expect(plan.generated).toBeUndefined();
  expect(plan.text).toBe('if x:\n    a  = 10 # keep\n    b =  20\n');
});

it('uses a resized array as the boundary for an inserted statement',()=>{
  const text='grid  = [[1, 2]] # data\nx =  2\n';
  const [grid,x]=program('grid = [[1, 2, 3]]\nx = 4\n');
  const plan=review(text,[grid,print(7),x]);
  expect(plan.generated).toBeUndefined();
  expect(plan.text).toBe('grid  = [[1, 2, 3]] # data\nprint(7)\nx =  4\n');
});

it('declines conflicting orders and ambiguous repeated targets during insertion',()=>{
  for(const [text,next] of [
    ['a = 1\nb = 2\n','b = 3\nprint(7)\na = 4\n'],
    ['a = 1\na = 2\n','a = 3\nprint(7)\na = 4\n'],
  ]){
    expect(review(text,program(next)).generated?.original).toBe(text);
  }
});
