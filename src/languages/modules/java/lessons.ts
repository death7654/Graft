export default {
  "field": {
    "title": "Read an instance field",
    "source": "static class Box {\n    private int value = 4;\n}\nBox b = new Box();\nb.value = 7;\nSystem.out.println(b.value);",
    "hint": "In this Graft class and main snippet, track the last write to b.value.",
    "explanation": "Construction starts value at 4. The enclosing class writes 7 before reading the field. Try removing that write."
  }
};
