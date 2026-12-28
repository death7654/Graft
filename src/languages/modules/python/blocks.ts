import { executable } from '../blocks';

export default [
  executable('with_file',"with_file", "with open({value}) as {file}:", "Close the file automatically when this section ends.", ""),
  executable('enumerate',"enumerate", "for {index}, {item} in enumerate({items}):", "Visit each item with its zero-based index.", ""),
];
