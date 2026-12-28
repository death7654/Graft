export default {
  "if_some": {
    "title": "Unwrap an optional value",
    "source": "fn main() {\n    if let Some(item) = Some(4) {\n        println!(\"{}\", item);\n    }\n}",
    "hint": "The pattern decides whether the body runs.",
    "explanation": "Some matches the pattern and binds the enclosed 4 to item. Try wrapping a different integer."
  }
};
