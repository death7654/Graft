import type {CustomBlockDef} from '../../../types';
import { executable } from '../blocks';

function vectorTransfer(sim:'vector_clone'|'vector_take',open:string,tip:string):CustomBlockDef{
  return {...executable(sim,sim,open,tip),declares:true,defines:[{arg:'name',type:'list'}]};
}

export default [
  vectorTransfer('vector_clone','let mut {name} = {source}.clone();',
    'Copy the vector and its nested rows. Editing the copy leaves the original unchanged.'),
  vectorTransfer('vector_take','let mut {name} = std::mem::take(&mut {source});',
    'Transfer the contents and leave an empty vector in the original binding.'),
  executable('class',"struct_def", "struct {Record} {", "Define a record with named fields.", "}", true),
  executable('member',"int_field", "{field}: i32,", "Store a signed 32-bit integer in a record."),
  executable('if_some',"if_some", "if let Some({item}) = {value} {", "Unwrap an optional value only when present.", "}"),
];
