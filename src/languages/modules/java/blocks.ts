import { executable, memberRead } from '../blocks';
export default [
  memberRead('.'),
  executable('construct','object','{type} {name} = new {type}();','Construct an instance with default fields.'),
  executable('member_write','member_write','{object}.{field} = {value};','Write a scalar field.'),
  executable('class','class_def','static class {Record} {','Define a nested class.','}',true),
  executable('member','field','private int {field} = {value};','Store a private field inside a class.'),
  executable('list_each','each','for (int {item} : {items}) {','Read each integer in a collection.','}'),
  executable('list_sort','sort','Collections.sort({items});','Sort an integer list in place.'),
];
