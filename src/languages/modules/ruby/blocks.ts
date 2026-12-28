import { idiom } from '../blocks';

export default [
  idiom("unless", "unless {value}", "Run when the condition is false or nil.", "end"),
  idiom("times", "{count}.times do |{index}|", "Repeat with an index starting at zero.", "end"),
];
