export default {
  "insert_at": {
    "title": "Make room in a table",
    "source": "local xs = {4, 9}\ntable.insert(xs, 2, 7)\nprint(xs[2])",
    "hint": "Lua sequences start at 1. Insertion shifts later entries.",
    "explanation": "The new sequence is 4, 7, 9. The second entry is now 7. Try reading the third."
  }
};
