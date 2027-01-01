import type { Stmt } from '../types';
import { BUILTIN } from './builtin';
import { parseCode } from './parser';

/** Built-in samples, written as Python and turned into blocks, so they work in every language.
 *  Add one by adding a row. The first is what a new workspace starts with. */
export const SAMPLES = [
  { title: 'Array basics', level:'Beginner', goal:'Add up the numbers in a list using a loop.', result:'62', code: `nums = [4, 8, 15]
nums.append(16)
nums[0] = 23
total = 0
for i in range(len(nums)):
    total += nums[i]
print(total)` },
  { title: 'Largest number', level:'Beginner', goal:'Compare scores and keep the highest one.', result:'95', code: `scores = [72, 95, 60, 88]
best = scores[0]
for i in range(1, len(scores)):
    if scores[i] > best:
        best = scores[i]
print(best)` },
  { title: 'FizzBuzz', level:'Intermediate', goal:'Use conditions to replace multiples of 3 and 5 with words.', result:'1, 2, Fizz, 4, Buzz, …, FizzBuzz', code: `for n in range(1, 16):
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
