export default {
  "enum_def": {
    "title": "Read a named constant",
    "source": "enum Colour {\n  Red = 3,\n  Blue = 8,\n}\nconsole.log(Colour.Blue);",
    "hint": "Look for an explicit initializer on Blue.",
    "explanation": "Blue is explicitly assigned 8. Try logging Colour.Red instead."
  }
};
