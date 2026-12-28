import { executable } from '../blocks';

export default [
  executable('unless',"unless", "unless {value}", "Run when the condition is false or nil.", "end"),
  executable('times',"times", "{count}.times do |{index}|", "Repeat with an index starting at zero.", "end"),
];
