import { idiom } from '../blocks';
import javascript from '../javascript/blocks';

export default [
  ...javascript,
  idiom("enum_def", "enum {Choice} {", "Define a named set of alternatives.", "}", true),
  idiom("enum_member", "{option} = {value},", "Give an enum member an explicit value."),
];
