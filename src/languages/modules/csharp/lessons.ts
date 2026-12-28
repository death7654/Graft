export default {
  "property": {
    "title": "Use a property",
    "source": "class MainProgram {\n  public class Box {\n    public int value { get; set; }\n  }\n  public static void Main(string[] args) {\n    Box b = new Box();\n    b.value = 7;\n    Console.WriteLine(b.value);\n  }\n}",
    "hint": "Which statement uses the setter?",
    "explanation": "The setter stores 7 on b. The getter reads that value when WriteLine runs. Try changing the assigned value."
  }
};
