import { idiom } from '../blocks';

export default [
  idiom("with_file", "with open({value}) as {file}:", "Close the file automatically when this section ends.", ""),
  idiom("enumerate", "for {index}, {item} in enumerate({items}):", "Visit each item with its zero-based index.", ""),
];
