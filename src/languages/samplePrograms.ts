import type { Stmt } from '../types';
import { BUILTIN } from './builtin';
import { parseCode } from './parser';

/** Built-in samples, written as Python and turned into blocks, so they work in every language.
 *  Add one by adding a row. The first is what a new workspace starts with. */
export const SAMPLES = [
  { title: 'Array basics', code: `nums = [4, 8, 15]
nums.append(16)
nums[0] = 23
total = 0
for i in range(len(nums)):
    total += nums[i]
print(total)` },
  { title: 'Largest number', code: `scores = [72, 95, 60, 88]
best = scores[0]
for i in range(1, len(scores)):
    if scores[i] > best:
        best = scores[i]
print(best)` },
  { title: 'FizzBuzz', code: `for n in range(1, 16):
    if n % 15 == 0:
        print("FizzBuzz")
    elif n % 3 == 0:
        print("Fizz")
    elif n % 5 == 0:
        print("Buzz")
    else:
        print(n)` },
];

export function sampleProgram(index = 0): Stmt[] {
  const python = BUILTIN.find((l) => l.id === 'python')!;
  return parseCode(SAMPLES[index].code, python).prog ?? [];
}
