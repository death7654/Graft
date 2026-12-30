import { executable } from '../blocks';

export default [
  executable('with_file',"with_file", "with open({value}) as {file}:", "Close the file automatically when this section ends.", ""),
];
