import type { LanguageConfigJSON } from '../types';
const cats = [
  { id: 'flow', name: 'Flow', colour: 45, blocks: ['flow_repeat', 'flow_for', 'flow_while', 'flow_if', 'flow_ifelse'] },
  { id: 'vars', name: 'Variables', colour: 330, blocks: ['set_var', 'change_var', 'var_get', 'push'] },
  { id: 'math', name: 'Math', colour: 120, blocks: ['num', 'str', 'binop', 'not', 'len', 'idx'] },
  { id: 'io', name: 'I/O', colour: 200, blocks: ['print'] },
];
export const LANGUAGES: LanguageConfigJSON[] = [
  { id: 'flowscript', name: 'FlowScript (JS-like)', version: '1.1', fileExtension: 'js', syntaxHighlightMode: 'javascript',
    indent: '  ', binary: '({a} {op} {b})', ops: { and: '&&', or: '||' }, not: '!{a}', len: '{a}.length', idx: '{a}[{b}]', categories: cats,
    templates: { set: { open: 'var {name} = {value};' }, change: { open: '{name} += {value};' }, print: { open: 'console.log({value});' },
      push: { open: '{name}.push({value});' }, repeat: { open: 'for (let i = 0; i < {times}; i++) {', close: '}' },
      for: { open: 'for (let {name} = {from}; {name} < {to}; {name}++) {', close: '}' }, while: { open: 'while ({cond}) {', close: '}' },
      if: { open: 'if ({cond}) {', close: '}', else: '} else {' } } },
  { id: 'pyblocks', name: 'PyBlocks (Python-like)', version: '1.1', fileExtension: 'py', syntaxHighlightMode: 'python',
    indent: '    ', binary: '({a} {op} {b})', ops: { and: 'and', or: 'or' }, not: 'not {a}', len: 'len({a})', idx: '{a}[{b}]', categories: cats,
    templates: { set: { open: '{name} = {value}' }, change: { open: '{name} += {value}' }, print: { open: 'print({value})' },
      push: { open: '{name}.append({value})' }, repeat: { open: 'for _ in range({times}):' },
      for: { open: 'for {name} in range({from}, {to}):' }, while: { open: 'while {cond}:' }, if: { open: 'if {cond}:', else: 'else:' } } },
  { id: 'clite', name: 'C-Lite / Systems', version: '1.0', fileExtension: 'c', syntaxHighlightMode: 'c',
    indent: '    ', binary: '({a} {op} {b})', ops: { and: '&&', or: '||' }, not: '!{a}', categories: cats,
    // "push", strings and lists are intentionally missing: they demonstrate the unsupported-block fallback.
    templates: { set: { open: 'int {name} = {value};' }, change: { open: '{name} += {value};' }, print: { open: 'printf("%d\\n", {value});' },
      repeat: { open: 'for (int i = 0; i < {times}; i++) {', close: '}' }, for: { open: 'for (int {name} = {from}; {name} < {to}; {name}++) {', close: '}' },
      while: { open: 'while ({cond}) {', close: '}' }, if: { open: 'if ({cond}) {', close: '}', else: '} else {' } } },
];
