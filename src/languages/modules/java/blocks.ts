import { idiom } from '../blocks';
export default [
  idiom('class_def','static class {Record} {','Define a nested class.','}',true),
  idiom('field','private int {field} = {value};','Store a private field inside a class.'),
  idiom('each','for (int {item} : {items}) {','Read each integer in a collection.','}'),
  idiom('sort','Collections.sort({items});','Sort an integer list in place.'),
];
