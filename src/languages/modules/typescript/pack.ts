import js from '../../packs/javascript.json';

// Node's CommonJS TypeScript mode, using the erasable JavaScript subset.
export default {
  ...js, id: 'typescript', name: 'TypeScript', fileExtension: 'cts', extensions: ['ts','tsx','mts'],
  description: 'CommonJS TypeScript with typed bindings, type aliases and interface blocks.',
  categories: [
    ...js.categories,
    { id: 'types', name: 'Types', colour: 218, blocks: ['typed', 'alias', 'interface', 'property'] },
  ],
  customBlocks: [...js.customBlocks,
    { id: 'typed', category: 'types', shape: 'statement', declares: true, sim: 'assign',
      message: '{binding} {name} of type {type} = {value}',
      args: [{ name: 'binding', kind: 'dropdown', options: ['const', 'let'] },
        { name: 'name', kind: 'name', default: 'score' },
        { name: 'type', kind: 'field', default: 'number', pattern: '[^;=]+?' },
        { name: 'value', kind: 'input' }],
      defines: [{ arg: 'name', type: 'int' }], code: { open: '{binding} {name}: {type} = {value};' } },
    { id: 'alias', sim:'declaration', category: 'types', shape: 'statement', message: 'type {name} is {type}',
      args: [{ name: 'name', kind: 'name', default: 'Score' }, { name: 'type', kind: 'field', default: 'number' }],
      code: { open: 'type {name} = {type};' } },
    { id: 'interface', sim:'declaration', category: 'types', shape: 'container', message: 'interface {name} {body}',
      args: [{ name: 'name', kind: 'name', default: 'Student' }, { name: 'body', kind: 'body' }],
      code: { open: 'interface {name} {', close: '}' } },
    { id: 'property', sim:'declaration', category: 'types', shape: 'statement', message: 'property {name} of type {type}',
      args: [{ name: 'name', kind: 'name', default: 'score' }, { name: 'type', kind: 'field', default: 'number' }],
      code: { open: '{name}: {type};' } },
  ],
  syntax: {grammar:"typescript",templateReader:true},
  modules: { ...js.modules, import: 'const { {names} } = require("./{module}.cts");' },
  project: { ...js.project, entry: 'main.cts', files: {
    'package.json': js.project.files['package.json'].replace(/main\.js/g, 'main.cts'),
  } },
};
