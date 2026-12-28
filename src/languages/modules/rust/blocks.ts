import { executable } from '../blocks';

export default [
  executable('class',"struct_def", "struct {Record} {", "Define a record with named fields.", "}", true),
  executable('member',"int_field", "{field}: i32,", "Store a signed 32-bit integer in a record."),
  executable('if_some',"if_some", "if let Some({item}) = {value} {", "Unwrap an optional value only when present.", "}"),
];
