import { idiom } from '../blocks';

export default [
  idiom("struct_def", "struct {Record} {", "Group related fields into one record.", "};", true),
  idiom("int_field", "int {field};", "Declare an integer field inside a structure."),
  idiom("pointer", "int *{pointer} = &{target};", "Store the address of an integer."),
];
