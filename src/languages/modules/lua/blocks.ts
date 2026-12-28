import { executable } from '../blocks';

export default [
  executable('pairs',"pairs", "for {key}, {item} in pairs({items}) do", "Visit all key and value pairs in a table.", "end"),
  executable('insert_at',"insert_at", "table.insert({items}, {position}, {value})", "Insert at a one-based position and shift later items."),
];
