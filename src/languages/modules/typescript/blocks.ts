import { executable, memberRead } from '../blocks';
import javascript from '../javascript/blocks';

export default [
  memberRead('.'),
  ...javascript,
  executable('enum_def',"enum_def", "enum {Choice} {", "Define a named set of alternatives.", "}", true),
  executable('enum_member',"enum_member", "{option} = {value},", "Give an enum member an explicit value."),
];
