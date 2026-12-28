import { idiom } from '../blocks';
export default [
  idiom('class_def','public class {Record} {','Define a nested class.','}',true),
  idiom('property','public int {field} { get; set; }','Expose a read-write integer property.'),
  idiom('each','foreach (int {item} in {items}) {','Read each integer in a collection.','}'),
  idiom('sort','{items}.Sort();','Sort an integer list in place.'),
];
