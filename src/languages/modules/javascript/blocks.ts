import { idiom } from '../blocks';

export default [
  idiom("new_set", "const {items} = new Set();", "Create a collection of unique values."),
  idiom("set_add", "{items}.add({value});", "Insert a value only if it is new."),
  idiom("keys", "for (const {key} of Object.keys({record})) {", "Visit the own enumerable keys of an object.", "}"),
];
