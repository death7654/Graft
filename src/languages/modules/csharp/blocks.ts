import { executable, memberRead } from '../blocks';
export default [
  memberRead('.'),
  executable('construct','object','{type} {name} = new {type}();','Construct an instance with default fields.'),
  executable('member_write','member_write','{object}.{field} = {value};','Write a scalar field.'),
  executable('class','class_def','public class {Record} {','Define a nested class.','}',true),
  executable('member','property','public int {field} { get; set; }','Expose a read-write integer property.'),
  executable('list_each','each','foreach (int {item} in {items}) {','Read each integer in a collection.','}'),
  executable('list_sort','sort','{items}.Sort();','Sort an integer list in place.'),
];
