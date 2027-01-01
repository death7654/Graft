import {expect,it} from 'vitest';
import {explainIssue} from '../src/services/diagnostics';

it.each([
  ['python','unexpected keyword argument','positional'],
  ['c','implicit declaration of function','header'],
  ['cpp','incomplete type','forward declaration'],
  ['rust','E0382','ownership'],
  ['javascript','value is not a function','module'],
  ['typescript','TS2322','declared type'],
  ['csharp','CS0246','namespace'],
  ['java','non-static method in static context','instance'],
  ['lua','attempt to index a nil value','table key'],
  ['r','subscript out of bounds','one-based'],
  ['ruby','NoMethodError','receiver']
])('explains %s diagnostics without applying another language’s rules',(language,message,word)=>{
  expect(explainIssue(message,language)).toContain(word);
  expect(explainIssue(message,'__proto__')).not.toBe(explainIssue(message,language));
});
