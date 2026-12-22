# Graft language packs

A language pack is one JSON file that tells Graft how to **write** a language (blocks → code), how to **read** it
(code → blocks) and which **extra blocks** that language needs. Python, C, C++, JavaScript and Lua are built-in packs
(`src/languages/packs/*.json`). Rust, and a richer Lua pack that replaces the built-in one when loaded, are in
`examples/language-packs/` to show how to add your own.

## Adding a language

| How | What happens |
|---|---|
| Put a `.json` in `src/languages/packs/` | Built in at the next build. |
| **File → Load language pack…** or drop the file on the window | Validated, saved, and switched to immediately. A file may hold one pack or an array of packs. |
| **Language panel → Edit language JSON…** | Edit the active pack and hot-swap it. Editing a built-in saves an override; **Restore built-in version** undoes it. |
| Desktop: copy the file into the `languages` folder (shown in the Language panel) | Loaded on the next start. |

Every file is checked first. Errors name the JSON path (`customBlocks[2].message: {x} must appear exactly once`),
and a pack with errors is never installed. Warnings (things that work but will not round-trip) are shown but do not block.

## Fields

```jsonc
{
  "id": "lua", "name": "Lua", "version": "1.0", "fileExtension": "lua",
  "syntaxHighlightMode": "python|c|cpp|javascript|plain",       // starting point for colours
  "highlight": { "keywords": [], "lineComment": "--", "blockComment": ["--[[", "]]"], "strings": ["\"", "'"], "preprocessor": false },
  "indent": "  ",
  "binary": "{a} {op} {b}",        // minimal parentheses. Wrap it, "({a} {op} {b})", to parenthesise every operation.
  "ops": { "and": "&&", "or": "||", "!=": "~=" },                   // spelling of operators
  "opTemplates": { "/": "int({a} / {b})" },                          // whole-expression override (e.g. integer division)
  "not": "!{a}", "len": "len({a})", "idx": "{a}[{b}]", "indexBase": 0,
  "boolToInt": "int({a})",         // shown/stored comparisons become 0/1 like the simulator. Use the form name({a}).
  "iter": ["i", "j", "k"],         // loop counters given to repeat blocks (Python uses ["_"])
  "prelude": ["#include <stdio.h>", "{imports}", "int main(void) {"], "postlude": ["    return 0;", "}"], "bodyIndent": 1,
  "skip": ["^regex for lines code-reading should ignore$"],
  "typing": { ... },               // declarations, see below
  "categories": [ { "id": "flow", "name": "Flow", "colour": 45, "blocks": ["flow_repeat", "my_block"] } ],
  "templates": { "set": { "open": "{name} = {value}" }, ... },
  "customBlocks": [ ... ],
  "functions": { ... },            // see below
  "native": { ... }                // see below
}
```

### templates

Keys: `set change print push repeat for while if break continue`. Each is `{ open, close?, else?, elseif?, alts? }`.

| key | placeholders |
|---|---|
| set, change, push | `{name}` `{value}` |
| print | `{value}` `{fmt}` (printf conversion chosen from the value's type) |
| repeat | `{times}` `{iter}` |
| for | `{name}` `{from}` `{to}` (exclusive end) |
| while, if, elseif | `{cond}` |

* `close` ends a block (`}`, `end`). Leave it out for indentation languages (Python).
  With a `close`, code is read by braces/keywords; without one, by indentation (any width).
* `alts` are extra spellings accepted **only when reading code** (e.g. Python's `for {name} in range({to}):`).
* Any other `{text}` stays literal, so Rust's `println!("{}", x)` just works.
* A kind with no template is "unsupported": the generator writes a comment and warns, nothing breaks.
  If a language has `for` but no `repeat`, repeat blocks are written as counting loops.

### typing (declarations)

```jsonc
"typing": {
  "strict": true,                                    // warn when a variable changes type or text meets numbers
  "decl":  { "int": "int {name} = {value};" },       // first top-level set of a variable
  "hoist": { "int": "int {name};", "list": ["int {name}[256];", "int {name}_len = 0;"] },   // declared at the top
  "fmt":   { "int": "%d", "str": "%s" },
  "strConcat": false, "strEq": "strcmp({a}, {b}) == 0", "strNe": "strcmp({a}, {b}) != 0", "lenStr": "(int)strlen({a})"
}
```
Types are inferred (`int`, `str`, `list`). A variable first set at the top level uses `decl`; anything else
(first used inside a loop, lists, values read from input) is declared once at the top with `hoist`.
**A `hoist` line must not look like a `decl` line** (`int x = 0;` is a real declaration when read back).

### functions

Without this section, function blocks are marked unsupported. User-defined functions from **My Functions** are turned
into ordinary function blocks (the same for every language), so this section is all a language needs to write them.

```jsonc
"functions": {
  "def": { "open": "fn {name}({params}){type} {", "close": "}" },
  "call": "{name}({args});", "return": "return {value};", "returnVoid": "return;",
  "param": "{name}: {type}", "noParams": "",
  "types": { "int": "i32", "float": "f64", "str": "&'static str", "void": "()" },   // parameters
  "returnTypes": { "int": " -> i32", "float": " -> f64", "str": " -> &'static str", "void": "" },  // def.open, if different
  "top": true,           // definitions go above the entry point (the last prelude line)
  "prototypes": false,   // true by default for "top" languages
  "sharedVars": false,   // functions cannot see the program's variables
  "recursion": true,
  "reserved": ["fn", "mod"],   // names not allowed; defaults to highlight.keywords
  "global": "global {name}"    // only for languages that need it
}
```

### native

How to build and run on the desktop. Every command is a program name plus a list of arguments; there is no shell.

```jsonc
"native": {
  "presets": [ { "command": "gcc", "flags": ["-O2"], "libs": ["-lm"] } ],   // first is the default
  "build": ["{flags}", "{sources}", "-o", "{output}", "{libs}"],           // leave out for interpreters
  "run": [],                 // interpreters: e.g. ["{flags}", "{entry}", "{libs}"]; compiled: program arguments
  "artifact": "graft_program",
  "timeoutSecs": 5, "buildTimeoutSecs": 60, "errorLine": "first",           // "last" for tracebacks
  "project": {               // optional: multi-file layout such as Cargo
    "entry": "src/main.rs", "name": "graft_project",
    "functions": { "path": "src/functions.rs", "declare": ["mod functions;", "use functions::*;"], "prefix": "pub ", "header": [] },
    "files": { "Cargo.toml": ["[package]", "name = \"{name}\""] }          // manifests and other support files
  }
}
```

Placeholders: `{flags}` `{entry}` `{sources}` (files with the entry's extension, except headers) `{output}` `{libs}`.
A pack without `native` uses the built-in settings with the same id; otherwise the Run panel asks for a command.

**Trust.** A pack that did not ship with Graft (including an edited built-in) cannot run until you approve it in the
Run panel, and must be approved again after any change. Pack commands must be plain program names, not paths or shells,
and project files must stay inside the project. These checks do not make a hostile pack safe: its program, and tools
such as Cargo build scripts, run with your permissions.

### customBlocks

Blocks the built-in set cannot express. They appear in the toolbox of that language only.

```jsonc
{ "id": "lua_floor", "category": "math", "shape": "value",         // statement | value | container
  "message": "round down {x}",                                      // every argument exactly once
  "args": [ { "name": "x", "kind": "input" } ],                     // field | name | number | dropdown | input | body
  "code": { "open": "math.floor({x})" },                            // containers also use "close"
  "needs": ["#include <math.h>"],                                   // lines added once to the prelude
  "defines": [ { "arg": "name", "type": "int" } ],                  // variable this block assigns (declared, linted)
  "valueType": "int", "sim": "print" }
```
* **Writing:** `{arg}` is replaced by the field text or the generated input expression.
* **Reading:** statements and containers are matched by their `code`. Value blocks are matched when written
  `name({a}, {b})` (dotted names such as `math.floor` are fine); other value forms are generate-only (a warning says so).
* **Running:** the step-by-step simulator cannot execute foreign code, so a custom block is shown as
  "not simulated"; `sim: "print"` makes it print its first input/field, and `defines` variables are set to 0.
* Custom blocks belong to their pack. Switching language keeps them in the workspace; the new language marks them unsupported.

## Tests

`npm test` (vitest) checks, for every built-in and example pack: blocks → code → blocks gives the same program, and
the generated program is **compiled/run with gcc, g++, python3, node, lua and rustc** and must print what the
simulator printed. Tools that are not installed are skipped.
