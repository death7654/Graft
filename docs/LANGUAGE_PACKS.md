# Graft language packs

A language pack describes block templates, code generation and parsing. Python, C, C++, JavaScript, Lua and Rust ship with Tree-sitter grammars. TypeScript uses the TypeScript compiler for syntax diagnostics. R, Ruby, Java and C# use installable Tree-sitter grammars with offline fallbacks. All five convert source to blocks using templates. The TypeScript module generates CommonJS files for Node with native .cts support. It handles JavaScript-compatible expressions, annotated bindings, type aliases and multiline interfaces. The TypeScript checker parses TS syntax without resolving imports or checking types. JSX is outside this mode. Some valid TypeScript constructs have no corresponding block. The examples directory also contains older, independent Lua and Rust packs.

## Compatibility

Use numeric `schema_version: 2` for new JSON packs. Keep the author's release in the separate string `version` field. The pack format, block presence reports and extension API have independent versions.

Graft treats a missing schema version as version 1. When reading that format it removes a leading dot from file suffixes and drops duplicate aliases without changing the first spelling. Loading a saved pack leaves the stored JSON intact. Installing a validated pack writes version 2. Use suffixes such as `cpp` and `hpp` without dots in version 2.

An unsupported schema or invalid simulator contract prevents the entire installation batch from being saved. A damaged pack found at startup is reported separately so other valid packs can load. To use a different grammar from an existing built-in, choose a distinct pack ID. Replacing a grammar invalidates its cached file analyses even when the file contents and modification times are unchanged.

## Runtime sockets

An argument with `kind: "input"` may specify `inputType`. Use `int` or `float` for a numeric socket, `str` for text, and `list` for an array. A list default names a variable. Omit `inputType` for polymorphic expressions. A value block's `valueType` supplies its Blockly output type. Blockly allows variables whose type is unknown. Both numeric types share a socket, so the simulator checks that array indexes are whole numbers within bounds. The portable simulator uses zero-based indexing and does not apply Python's negative-index convention.

## Collection behavior

The optional `collections` object configures the simulator, block guide and experiments. Set `negativeIndex` to true for end-relative list reads and writes, as in the Python and Ruby packs. The language-neutral default remains zero-based with no negative indexing.

| assignment | Built-in packs | Simulated direct assignment |
| --- | --- | --- |
| share | Python, Ruby, JavaScript, TypeScript, Java, C#, Lua | Both names refer to the same collection. This is the default for new pack IDs. |
| copy | C++, R | The destination receives independent storage. The simulator eagerly copies nested rows within a budget. |
| move | Rust | A vector moves to the destination. A moved name requires reinitialization. Repeated integer arrays copy and cannot grow or shrink. |
| fixed | C | Whole-array assignment requires an explicit element copy. |

These rules describe block simulation. Native compilers still determine ownership, reference parameters and lifetime validity. Function arguments in the simulator continue to share rows. Existing overrides without a policy inherit the corresponding built-in policy.

## Building a language module

For a simple language, install a JSON pack or add it to `src/languages/packs/`. For a language that needs shared definitions, a grammar, or runtime presets, create `src/languages/modules/<id>/`. Use the Ruby module as a standalone example and TypeScript as an example that inherits JavaScript templates.

| File | Purpose |
| --- | --- |
| `pack.ts` | Default export a pack object. Its unique id should match the folder. The build discovers it automatically. |
| `runner.ts` | Optionally default export an array of trusted presets. Each has command, flags, libs, compiled and timeout. Set project to true to run in the project directory without appending the entry path. |
| `grammar.ts` | Optional trusted provider for a packaged WASM asset or a syntax checker. The module directory is the grammar ID. |
| `<grammar>.wasm` | Optionally include a compatible Tree-sitter grammar and use its basename as syntax.grammar. Rebuild and inspect the Language panel to confirm it loaded. |

The web editor and Tauri webview use the same WASM loader. The separate Rust check_syntax command has a fixed grammar list in `src-tauri/src/parser.rs` and requires a native crate to extend it. Without a loaded grammar, Graft tries the line templates. Files that cannot be converted are kept as text. Native commands come from trusted application code or user settings. Installing JSON cannot register an executable or WASM binary.

Use fileExtension for output and extensions for additional input suffixes, without dots. Matching ignores case. The first matching language wins unless Add files explicitly prefers the current language. For example, the C++ pack also recognizes cc, cxx, hpp and hxx.

## Install the additional parsers

Run these commands from the project root before starting Vite or building Tauri.

~~~sh
npm ci
npm run grammars
node scripts/graft.mjs languages
~~~

The installer uses pinned packages, disables package lifecycle scripts for the downloads and keeps their dependencies separate from the app. It checks the exported grammar name, loads the grammar in the installed web-tree-sitter runtime and parses a language sample for each requested file. All requested files must pass before any are activated. CI requires all four grammar assets. To refresh just R, run `npm run grammars -- r`.

For offline installation, place compatible trusted binaries named `java.wasm`, `ruby.wasm`, `csharp.wasm` and `r.wasm` in a folder. Run `npm run grammars -- --from ./my-grammars`. Append individual language IDs to install a subset. The local directory `src/languages/modules/<id>/parser.local/` is ignored by Git. The app bundles its contents at build time. Restart Vite after changing a parser. Use upstream packages with their applicable license notices for distribution.

The registry reports **tree-sitter** when a binary is active. If a binary is unavailable, R uses a recursive-descent parser with precedence climbing, named arguments, assignments, indexing, namespaces, formulas, pipes and control flow. This fallback has a nesting limit of 400 and does not implement every R lexical or semantic rule. Ruby, Java and C# have structural fallbacks. The syntax command checks source independently of template coverage. When templates cannot represent a syntax-checked file, Graft can preserve it as native source blocks. These blocks regenerate in the original language and require Native Run. They do not provide simulator semantics. Mixing them with generated blocks can break entry points. Review the generated file before running. Source containing the reserved block line separator or lacking a full parser may remain in source-only editing.

## Executable mappings

Module definitions may opt into a simulator operation with the executable helper. Ruby times counts from zero and restores the outer index. Unless supports comparisons and the false and nil literals. The simulator does not model every Ruby value type. Java and C# sorting uses numeric order. Java, C# and C++ collection loops iterate a snapshot. JavaScript and TypeScript sets support creation and insertion of unique scalars. R superassignment targets the global frame for top-level functions. Nested lexical environments and closures require native execution.

The executable module suite checks every built-in idiom for a registered operation. Runtime coverage is specific to the values and forms that operation accepts.

| Language | Simulator behavior | Boundary |
| --- | --- | --- |
| Python | Enumerate lists and read project text with read or readline inside a with block | Exact project paths only. No host filesystem access, writes or binary reads. |
| Lua | One-based table insertion and pairs over dense arrays | Sparse and associative tables require Native Run. |
| JavaScript and TypeScript | Array keys, scalar sets and numeric enum members | Object prototypes and arbitrary property enumeration require a runtime. |
| C | Integer addresses, dereferencing, stores, record fields and repeatable pseudo-random values | Symbolic references only. Native rand sequences vary. |
| C++ | Scalar fields, default construction, named methods, single inheritance, aliases, simple namespaces and end-of-program destruction | Overloading, access checks, complex types and precise scope lifetimes require a compiler. |
| Java and C# | Nested class definitions, simple construction and scalar fields or properties | Access modifiers and general method dispatch require the native runtime. |
| Rust | Record declarations and direct Some or None patterns | Ownership, borrowing and indirect option values require Native Run. |
| R | Numeric vector reductions, pipes to simple functions, frame columns, factors, numeric summaries and index plots | Open Console for the plot. Statistical models, package evaluation, recycling and missing values need R. |

Native source blocks still need their original runtime. Type and import declarations are recorded without running external modules.

A simulator mapping needs a source-to-block test and an execution assertion. A native-only block needs a round-trip test with the original runtime when available.

## Grammar providers

The editor, project import worker and Node CLI discover the same providers. Select one with `syntax.grammar`. Different packs can share a provider. A grammar ID may have only one provider. Rebuild after adding a trusted module. JSON packs can select installed providers without loading additional executable code.

For a Tree-sitter grammar installed as a dependency, create `modules/example/grammar.ts` using the actual package and file names.

~~~ts
import wasm from 'tree-sitter-example/tree-sitter-example.wasm?url';
export default {wasm};
~~~

Alternatively place a compatible WASM file directly inside the module folder. The filename without .wasm determines its grammar ID. Use either registration mechanism once per ID.

~~~json
{
  "syntax": {
    "grammar": "example",
    "bodyNodes": ["block", "statement_block"],
    "entryHeads": ["fn main("],
    "rules": [
      {"node":"break_statement", "within":["while_statement","for_statement"], "message":"Break needs a loop"}
    ]
  }
}
~~~

For Tree-sitter, bodyNodes lists the nearest nested bodies that supply block contents. Entry heads are literal prefixes compared after removing whitespace. A match unwraps the entry point. An empty list disables unwrapping. Omitted settings retain the older reader defaults.

For languages with existing line readers, `syntax.templateReader` enables Tree-sitter validation followed by template conversion. Graft masks parsed comments while preserving line offsets. Optional rule fields `text` and `parent` restrict matches to an exact token and immediate parent type.

A checker provider exports a kind of compiler, parser or structural and an asynchronous load function returning a synchronous checker. The checker receives source text and returns diagnostics with one-based line, col and message. An optional source string can mask comments for conversion while preserving line positions. See the R and TypeScript modules. Structural checks cover balanced delimiters, quoted text, comments and selected language rules such as Ruby block endings and Java iteration syntax. They can miss syntax errors or flag valid constructs outside the supported subset, including multiline literals.

~~~sh
node scripts/graft.mjs languages
node scripts/graft.mjs syntax examples/countdown.py
node scripts/graft.mjs syntax input.my examples/language-packs/lua.json
~~~

The syntax command reports the selected checker independently of block conversion and exits with a nonzero status on diagnostics or missing grammar. The optional JSON pack overrides extension selection. Use analyze to check block conversion separately.

## Project modules

The active file is the default entry. Pin another file under Projects to keep Native Run and exports on that entry while editing. The simulator and code editor follow the active file. Graft follows function calls, including nested expressions, and emits each reachable file once. A module contributes its function definitions. Only the entry runs top-level statements. Local definitions win. Duplicate providers produce a warning and resolve in project order. Circular imports and calls back to the entry can fail in native runtimes. Select **Copy definitions** to put reachable functions in one source file. Calls inside opaque code blocks cannot be resolved statically.

A Python-style pack can declare the following fields.

```json
{
  "modules": {
    "import": "from {module} import {names}",
    "library": "import {lib}"
  },
  "project": {
    "entry": "main.py",
    "source": "{file}",
    "dependency": "{lib}",
    "files": { "requirements.txt": "{deps}" }
  }
}
```

The optional modules.export template receives all function names. modules.header adds a C-style header. modules.declare adds one declaration per reachable module in the entry, and modules.functionPrefix marks exported definitions. See the Rust pack for Cargo layout and visibility. project.std excludes standard libraries, project.separator joins dependency lines, and project.imports can suppress generated library lines. Manifest templates accept {name} and {deps}.

## Large folders

Folder selection reads up to 16 files concurrently, without a file-count cutoff. Generated, hidden and dependency directories are filtered. There is no fixed file-size filter. Sources above 500,000 characters stay editable as text to avoid creating a very large Blockly workspace. The Explorer searches files and functions and pages each section in groups of 100. Import and generation still use memory proportional to the project. Autosave writes changed files to IndexedDB. Keep a separate folder or ZIP backup. Storage quota, available memory and ZIP32 limits still apply.

## Source trees and libraries

Use **File > Open folder** for a source directory. A saved Graft folder loads project.json first. Other folders are converted where possible. Text files remain editable, and converted files retain their original source. **File > Export project (ZIP)** includes the block project, generated files and a separate sources directory. Extract the ZIP before reopening the folder. Binary assets, hidden files, dependency directories and unrecognized suffixes are outside this import workflow.

In **Native Run**, select a source path to run the imported tree in a temporary folder. This uses the imported source plus edits to text files. Choose Generated blocks to run edits made on the canvas. Only run trusted projects. Install the appropriate interpreter, compiler and dependencies separately.

Add libraries in Files or the code toolbar. Python accepts numpy@2.1.0 as np, JavaScript accepts @scope/name@1.2.3, and Cargo accepts serde@1.0. The optional project.pinned template receives {lib} and {version}. For Python use {lib}=={version}. The library template can use {binding} for a local name and {alias} for the Python alias clause. Version conflicts produce a warning. Templates produce manifests and import lines and do not install packages.

## Language examples

R supports x <- 5, x = 5 and 5 -> x. Numeric vectors use c(1, 2, 3). Graft translates between zero-based block indices and one-based R indices. The Rscript preset runs scripts with --vanilla.

The C++ Classes category includes class definitions, access sections, fields, methods, object declarations and calls. A class referenced through an object block in a separate file is emitted in a header. Use Native Run for object behavior. The simulator does not implement C++ object lifetimes, overload resolution or templates.

## Learning tools

Learn lets you predict the next printed value and compare the result by stepping through the trace. Practice saves completed loop exercises locally. Big O models polynomial, logarithmic and exponential growth. The chart shows relative growth rather than measured execution time. It treats varying bounds as the same input size, uses the dominant branch, and reports Unknown when a bound or call cannot be modeled. These estimates cannot prove termination.

Run `npm test` and `npm run build` after adding a module. Add a runtime test for any new command and a grammar test if you supply WASM.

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
  "customBlocks": [ ... ]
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

## Language-specific tools

Graft discovers a default array of custom block definitions in each
`src/languages/modules/<id>/blocks.ts` at build time. The module folder matches
the pack ID. The loader adds the group to the toolbox before validation.
Use `idiom` from `modules/blocks.ts` for a native statement or container.
Pass an empty closing string for indentation-based bodies. The `value`
placeholder accepts an expression and other placeholders are identifiers.
Use a full custom definition for other field types or simulator operations.

| Pack | Examples |
| --- | --- |
| Python | File context managers and enumeration |
| C | Structures, integer fields and pointers |
| C++ | Classes, namespaces and range loops |
| JavaScript | Sets and object keys |
| TypeScript | JavaScript tools and enums |
| Rust | Structures and optional values |
| Lua | Key-value iteration and indexed insertion |
| Ruby | Unless and counting loops |
| R | Right assignment, data frames, summaries and plots |

The simulator labels and skips `nativeOnly` statements and their bodies.
Use Native Run with the required toolchain to see their effects. A later
simulator step that depends on a skipped statement can give incomplete results.
The built-in R, Ruby and TypeScript readers use templates. The other six
packs also have syntax grammars. Conversion can normalize formatting and
discard comments. Choose **Save as source** while editing to preserve a separate
text file in the project, including incomplete syntax. It stays independent
of the generated blocks. Drafts above 500,000 characters use this path.

## Extension API 1

The typed helper in `src/languages/sdk.ts` accepts an API number, target language ID, category ID, display name and block definitions. `extendPack` validates the resulting pack, leaving the base object intact. The SDK is a build-time TypeScript API. Installed JSON packs do not load arbitrary plugin scripts.

Select Python and choose **Create API blocks from Python** to inspect a local module or stub and review its generated pack before applying it. Alternatively run `npm run graft -- api maths.py maths-pack.json`. Use a file whose basename is its Python import name. Install or make the module available separately in your runtime.

Discovery reads top-level public functions with simple required positional arguments. The reader excludes decorators, async definitions, optional arguments, unpacking and keyword-only signatures. Explicit `None` returns generate statements. Other signatures become value blocks with scalar type hints. Unannotated returns default to integer hints. Calls require native execution.

## Entry classes

The Java and C# modules share `modules/managed.ts`. Use `{functions}` in the prelude to place static methods inside a class before the entry method. Generated helpers and entry class names are reserved by convention. These packs target simple console programs, scalar functions and integer lists. Java generics, C# LINQ and arbitrary class hierarchies have no general semantic model yet.

## Adding language support in stages

1. Inspect a file with the outline CLI command. It works on UTF-8 text without loading a grammar. Each region uses a half-open UTF-16 offset range and one-based inclusive line numbers. Concatenating the slices reproduces the decoded source.
2. Define generation templates and test a portable subset with generate, parseCode and runProgram. Keep original source for constructs outside that subset.
3. Use the language panel designer or the SDK designBlock helper for native-specific statements, expressions and containers. The designer creates up to 16 expression inputs from named placeholders. Repeated placeholders share an input. The reserved body slot is added automatically for containers. Generated blocks default to nativeOnly. The designer also offers explicit simulator mappings for compatible templates.

### Teaching a language block

Choose a simulator behavior that matches the generated source. The simulator trusts the mapping. It does not execute the template or install a library.

| Behavior | Shape | Slots |
| --- | --- | --- |
| Print | Statement | {value} expression |
| Assign | Statement | {name} identifier and {value} expression |
| Repeat | Container | {count} integer expression and {index} scoped identifier starting at zero |

Repeat restores the previous index after the loop. Use it only where this matches the language. For other semantics, implement a dedicated simulator handler and add a parse, generate and execution test.

In the designer, enable **Add a prediction exercise**. For a JSON pack, put a lesson object directly on its custom block. Built-in modules can export a default object from lessons.ts alongside blocks.ts, keyed by local block ID. For example, the R module can teach right_assign with this entry.

    {
      "right_assign": {
        "title": "Follow the arrow",
        "source": "5 -> x\nprint(x + 2)",
        "hint": "Which name receives 5?",
        "explanation": "The arrow stores 5 in x. Adding 2 prints 7."
      }
    }

Use up to 600 characters per text field and 8000 for source. Choose deterministic examples requiring no input, files or external services. Include printed output and keep the trace under 400 steps. The guide computes answers with the current pack and compares lines exactly, allowing a final newline. Verify that the example parses into the intended block and has no skipped operations. See tests/blockGuide.test.ts.
4. Register a compatible grammar for syntax diagnostics and tree conversion. The block checker handles portable expressions conservatively. Arbitrary custom blocks invalidate inferred variable types.
5. Verify generated files with a real toolchain before advertising native support. Test comments, malformed edits, non-ASCII identifiers, imports, repeated names, recursion and language-specific numeric semantics.

The outline and custom block labels do not execute a parser or a compiler. Pack validation checks shape and placeholders. It cannot verify generated code or guarantee that a third-party runtime is safe.
