import { arrays } from '../arrays';
const vectors = arrays({
  arr_new: '{name} = [{items}]', arr_set: '{name}[{index}] = {value}',
  arr_sort: '{name}.sort!', arr_pop: '{name}.pop', arr_each: '{name}.each do |{item}|',
}, 'end');

export default {
  collections:{assignment:'share',negativeIndex:true},
  id: 'ruby', syntax:{grammar:'ruby',templateReader:true,rules:[{node:'identifier',parent:'program',text:'end',message:'Unexpected end'}]}, name: 'Ruby', fileExtension: 'rb', indent: '  ',
  binary: '{a} {op} {b}', ops: { and: '&&', or: '||' }, not: '!{a}',
  len: '{a}.length', idx: '{a}[{b}]', highlight: { lineComment: '#', keywords: ['def', 'end', 'if', 'else', 'elsif', 'while', 'do', 'return', 'next', 'break'] },
  customBlocks: [...vectors,...['false','nil'].map(name=>({
    id:'literal_'+name,category:'literals',shape:'value',message:name,args:[],code:{open:name},sim:'falsey',valueType:'int',
  }))],
  categories: [
    {id:'literals',name:'Ruby literals',colour:210,blocks:['literal_false','literal_nil']},
    { id: 'arrays', name: 'Arrays', colour: 240, blocks: vectors.map(d => d.id) },
    { id: 'flow', name: 'Flow', colour: 45, blocks: ['flow_if', 'flow_ifelse', 'flow_repeat', 'flow_for', 'flow_while', 'flow_break', 'flow_continue'] },
    { id: 'values', name: 'Values', colour: 210, blocks: ['set_var', 'change_var', 'print', 'push', 'var_get', 'num', 'str', 'binop', 'not', 'len', 'idx'] },
  ],
  templates: {
    set: { open: '{name} = {value}' }, change: { open: '{name} += {value}' },
    print: { open: 'puts({value})' }, push: { open: '{name}.push({value})' },
    repeat: { open: '({times}).times do |{iter}|', close: 'end' },
    for: { open: '({from}...{to}).each do |{name}|', close: 'end' },
    while: { open: 'while {cond}', close: 'end' },
    if: { open: 'if {cond}', else: 'else', elseif: 'elsif {cond}', close: 'end' },
    break: { open: 'break' }, continue: { open: 'next' },
  },
  boolToInt: '(({a}) ? 1 : 0)',
  opTemplates: { '/': '(({a}).fdiv({b})).truncate' },
  // Ruby assignments inside .each/.times introduce block-local names.
  typing: {
    decl: { int: '{name} = {value}', str: '{name} = {value}', float: '{name} = {value}' },
    hoist: { list: '{name} = []', int: '{name} = (nil)', str: '{name} = (nil)', float: '{name} = (nil)' },
  },
  functions: { def: { open: 'def {name}({params})', close: 'end' }, call: '{name}({args})', return: 'return {value}', returnVoid: 'return' },
  modules: { import: 'require_relative "{module}"', library: 'require "{lib}"' },
  skip: ['^require(_relative)? '],
};
