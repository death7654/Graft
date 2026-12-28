import { idiom } from '../blocks';

export default [
  idiom("struct_def", "struct {Record} {", "Define a record with named fields.", "}", true),
  idiom("int_field", "{field}: i32,", "Store a signed 32-bit integer in a record."),
  idiom("if_some", "if let Some({item}) = {value} {", "Unwrap an optional value only when present.", "}"),
];
