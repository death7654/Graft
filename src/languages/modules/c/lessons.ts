export default {
  "write_pointer": {
    "title": "Write through a pointer",
    "source": "int main() {\n    int n = 4;\n    int *p = &n;\n    *p = 8;\n    printf(\"%d\\n\", n);\n}",
    "hint": "Which variable lives at the address stored in p?",
    "explanation": "The pointer stores the address of n. Writing through *p changes n itself to 8. Try removing the write."
  }
};
