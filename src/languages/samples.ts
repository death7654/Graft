import type { LanguageConfigJSON } from '../types';
const cats = [
  { id: 'flow', name: 'Flow', colour: 45, blocks: ['flow_repeat', 'flow_if'] },
  { id: 'vars', name: 'Variables', colour: 330, blocks: ['set_var', 'var_get', 'push'] },
  { id: 'math', name: 'Math', colour: 120, blocks: ['num', 'binop'] },
  { id: 'io', name: 'I/O', colour: 200, blocks: ['print'] },
];
export const LANGUAGES: LanguageConfigJSON[] = [
  { id: 'flowscript', name: 'FlowScript (JS-like)', version: '1.0', fileExtension: 'js', syntaxHighlightMode: 'javascript',
    indent: '  ', binary: '({a} {op} {b})', categories: cats,
    templates: { set: { open: 'var {name} = {value};' }, print: { open: 'console.log({value});' },
      push: { open: '{name}.push({value});' }, repeat: { open: 'for (let i = 0; i < {times}; i++) {', close: '}' },
      if: { open: 'if ({cond}) {', close: '}' } } },
  { id: 'pyblocks', name: 'PyBlocks (Python-like)', version: '1.0', fileExtension: 'py', syntaxHighlightMode: 'python',
    indent: '    ', binary: '({a} {op} {b})', categories: cats,
    templates: { set: { open: '{name} = {value}' }, print: { open: 'print({value})' },
      push: { open: '{name}.append({value})' }, repeat: { open: 'for _ in range({times}):' }, if: { open: 'if {cond}:' } } },
  { id: 'clite', name: 'C-Lite / Systems', version: '0.9', fileExtension: 'c', syntaxHighlightMode: 'c',
    indent: '    ', binary: '({a} {op} {b})', categories: cats,
    // "push" intentionally missing: demonstrates the unsupported-block fallback.
    templates: { set: { open: 'int {name} = {value};' }, print: { open: 'printf("%d\\n", {value});' },
      repeat: { open: 'for (int i = 0; i < {times}; i++) {', close: '}' }, if: { open: 'if ({cond}) {', close: '}' } } },
];
