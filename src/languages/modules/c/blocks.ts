import type {CustomBlockDef} from '../../../types';
import { executable, memberRead } from '../blocks';

export default [
  executable('class',"struct_def", "struct {Record} {", "Group related fields into one record.", "};", true),
  executable('member',"int_field", "int {field};", "Declare an integer field inside a structure."),
  memberRead('.'),
  executable('construct','object','struct {type} {name};','Create a record.'),
  executable('member_write','member_write','{object}.{field} = {value};','Set a field of a record.'),
  {id:'dereference',category:'idioms',shape:'value',sim:'deref',message:'read through {pointer}',
    args:[{name:'pointer',kind:'name',default:'p'}],code:{open:'*{pointer}'}} satisfies CustomBlockDef,
  executable('store','write_pointer','*{pointer} = {value};','Update the referenced variable.'),
  executable('address',"pointer", "int *{pointer} = &{target};", "Store the address of an integer."),
];
