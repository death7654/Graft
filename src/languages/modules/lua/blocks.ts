import { idiom } from '../blocks';

export default [
  idiom("pairs", "for {key}, {item} in pairs({items}) do", "Visit all key and value pairs in a table.", "end"),
  idiom("insert_at", "table.insert({items}, {position}, {value})", "Insert at a one-based position and shift later items."),
];
