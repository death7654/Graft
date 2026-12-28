import { it, expect } from 'vitest';
import { analyzeComplexity, growth } from '../src/analysis/complexity';
import { parseLines } from '../src/languages/parser';
import { BUILTIN } from '../src/languages/builtin';

function cost(text: string) {
  const parsed = parseLines(text, BUILTIN[0]);
  expect(parsed.error).toBeUndefined();
  return analyzeComplexity(parsed.prog!);
}
it.each([
  ['n = 12\nfor i in range(n):\n    print(i)', 'O(1)'],
  ['for i in range(n):\n    for j in range(i):\n        print(j)', 'O(n\u00b2)'],
  ['for i in range(n * n):\n    print(i)', 'O(n\u00b2)'],
  ['while n > 1:\n    n = n // 2', 'O(log n)'],
  ['i = 0\nwhile i < n:\n    i = i + 2', 'O(n)'],
  ['i = 1\nwhile i * i < n:\n    i += 1', 'O(\u221an)'],
  ['while n > 0:\n    print(n)', 'Unknown'],
  ['while n > 0:\n    n += 1', 'Unknown'],
  ['def f(n):\n    if n > 0:\n        f(n - 1)\nf(n)', 'O(n)'],
  ['def f(n):\n    f(n)\nf(n)', 'Unknown'],
])('%s', (code, expected) => expect(cost(code).time).toBe(expected));
it('estimates list growth separately from work', () => {
  const c = cost('for i in range(n):\n    nums.append(i)');
  expect(c.space).toBe('O(n)');
  expect(growth(c, 10)).toBe(10);
});
