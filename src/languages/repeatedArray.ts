import type {CustomBlockDef} from '../types';

// Only scalar repetition is portable. Avoid Python list aliasing and JS object sharing.
const templates:Record<string,string>={
  c:'int {name}[{count} + 256]; int {name}_len = {count}; for (int {name}_i = 0; {name}_i < {name}_len; ++{name}_i) {name}[{name}_i] = {value};',
  lua:'local {name} = {} for i = 1, {count} do {name}[i] = {value} end',
  cpp:'std::vector<int> {name}({count}, {value});',
  rust:'let mut {name} = [{value}; {count}];',
  python:'{name} = [{value}] * {count}',
  javascript:'const {name} = Array({count}).fill({value});',
  typescript:'const {name} = Array({count}).fill({value});',
  ruby:'{name} = Array.new({count}, {value})',
  r:'{name} <- rep({value}, times = {count})',
  java:'ArrayList<Integer> {name} = new ArrayList<>(Collections.nCopies({count}, {value}));',
  csharp:'List<int> {name} = new List<int>(System.Linq.Enumerable.Repeat({value}, {count}));',
};
export function repeatedArray(id:string):CustomBlockDef|undefined{
  if(!Object.prototype.hasOwnProperty.call(templates,id))return;
  return {id:'repeat_array',category:'arrays',shape:'statement',portable:true,declares:true,sim:'list_repeat',
    message:'array {name} repeat {value} times {count}',tooltip:'Create an array with N copies of an integer. Zero makes an empty array.',
    args:[{kind:'name',name:'name',default:'items'},{kind:'number',name:'value',default:0},{kind:'number',name:'count',default:4}],
    needs:id==='cpp'?['#include <vector>']:undefined,code:{open:templates[id]},defines:[{arg:'name',type:'list'}]};
}
