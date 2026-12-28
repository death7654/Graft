import { executable } from '../blocks';

export default [
  executable('set_new',"new_set", "const {items} = new Set();", "Create a collection of unique values."),
  executable('set_add',"set_add", "{items}.add({value});", "Insert a value only if it is new."),
  executable('keys',"keys", "for (const {key} of Object.keys({record})) {", "Visit the own enumerable keys of an object.", "}"),
];
