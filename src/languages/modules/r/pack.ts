import { arrays } from '../arrays';
import ruby from '../ruby/pack';

const vectors = arrays({
  arr_new: '{name} <- c({items})', arr_set: '{name}[({index}) + 1] <- {value}',
  arr_sort: '{name} <- sort({name})', arr_pop: '{name} <- head({name}, -1)',
  arr_each: 'for ({item} in {name}) {',
}, '}');

export default {
  ...ruby, id: 'r', syntax:{grammar:'r',templateReader:true}, name: 'R', fileExtension: 'R', indexBase: 1,
  collections:{assignment:'copy'},
  description: 'R scripts with left and right assignment, one-based vectors, functions and packages.',
  highlight: { lineComment: '#', keywords: ['if', 'else', 'for', 'while', 'function', 'return', 'next', 'break', 'in', 'library', 'source'] },
  len: 'length({a})', boolToInt: 'as.integer({a})',
  ops: { and: '&&', or: '||', '%': '%%', '/': '%/%' },
  opTemplates: { '/': 'trunc({a} / {b})' },
  typing: { lenStr: 'nchar({a})', hoist: { list: '{name} <- c()' } },
  templates: {
    set: { open: '{name} <- {value}', alts: ['{value} -> {name}', '{name} = {value}'] },
    change: { open: '{name} <- {name} + ({value})' },
    print: { open: 'cat({value}, "\\n", sep = "")', alts: ['print({value})'] },
    push: { open: '{name} <- c({name}, {value})' },
    repeat: { open: 'for ({iter} in seq_len({times})) {', close: '}' },
    for: { open: 'for ({name} in ({from} + seq_len(max(0, {to} - ({from}))) - 1)) {', close: '}' },
    if: { open: 'if ({cond}) {', else: '} else {', elseif: '} else if ({cond}) {', close: '}' },
    while: { open: 'while ({cond}) {', close: '}' },
    break: { open: 'break' }, continue: { open: 'next' },
  },
  functions: { def: { open: '{name} <- function({params}) {', close: '}' }, call: '{name}({args})', return: 'return({value})', returnVoid: 'return()' },
  modules: { import: 'source("{module}.R")', library: 'library({lib})' },
  skip: ['^source\\('],
  categories: [...ruby.categories.filter(c=>c.id!=='literals'), { id: 'packages', name: 'R tools', colour: 165, blocks: ['use_lib', 'right_assign','vector_sum','vector_mean','vector_min','vector_max','vector_prod'] }],
  customBlocks: [...vectors,
    ...['sum','mean','min','max','prod'].map(op=>({
      id:'vector_'+op,category:'packages',shape:'value',sim:'aggregate',valueType:'float',
      message:op+' of {items}',args:[{name:'items',kind:'input'}],code:{open:op+'({items})'}
    })),
    { id: 'right_assign', category: 'packages', shape: 'statement', declares: true, sim: 'assign',
      message: '{value} -> {name}', args: [{ name: 'value', kind: 'input' }, { name: 'name', kind: 'name', default: 'x' }],
      defines: [{ arg: 'name', type: 'int' }], code: { open: '{value} -> {name}' } },
    { id: 'use_lib', category: 'packages', shape: 'statement', import: true,
    message: 'load package {lib}', args: [{ name: 'lib', kind: 'field', default: 'stats' }], code: { open: 'library({lib})' } }],
};
