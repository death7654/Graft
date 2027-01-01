import {expect,it} from 'vitest';
import {suggestFix,applyFix} from '../src/services/draftFix';
import {lineOffsets} from '../src/components/runner/ProblemSource';

it('previews one punctuation change while preserving whitespace and line endings',()=>{
  const source='x = 4\r\nif x > 1  \r\n    print(x)\r\n';
  const fix=suggestFix('python',source,2,'invalid syntax')!;
  expect(fix.before).toBe('if x > 1  ');
  expect(fix.after).toBe('if x > 1:  ');
  expect(applyFix(fix,'python',source)).toBe('x = 4\r\nif x > 1:  \r\n    print(x)\r\n');
  expect(applyFix(fix,'python',source+' ')).toBeUndefined();
  expect(applyFix(fix,'cpp',source)).toBeUndefined();
});
it('does not suggest edits to comments, strings or incomplete control statements',()=>{
  for(const line of ['if :','if x # note','if x == "a"','if x >','if x:']){
    expect(suggestFix('python',line+'\n    pass',1,'syntax')).toBeUndefined();
  }
  expect(suggestFix('cpp','if (ready)',1,'expected ;')).toBeUndefined();
  expect(suggestFix('cpp','return 3',1,'unknown variable')).toBeUndefined();
  expect(suggestFix('cpp','return 3',1,"expected ';'")?.after).toBe('return 3;');
});
it('preserves source offsets across mixed line endings and UTF-16 characters',()=>{
  expect(lineOffsets('a\r\nb\rc\n\u{1f680}\n')).toEqual([0,3,5,7,10]);
});

it('requires an explicit diagnostic and a single unfinished final delimiter',()=>{
  expect(suggestFix('r','mean(c(1,2)',1,"expected ')'")?.after).toBe('mean(c(1,2))');
  expect(suggestFix('typescript','values[2',1,"']' expected")?.after).toBe('values[2]');
  expect(suggestFix('javascript','fn(1\n)',1,"expected ')'")).toBeUndefined();
  expect(suggestFix('ruby','f(g(3',1,"expected ')'")).toBeUndefined();
  expect(suggestFix('lua','if n > 1\n  print(n)\nend',1,"'then' expected")?.after).toBe('if n > 1 then');
});
