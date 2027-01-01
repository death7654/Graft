/* ---------- language-neutral program ---------- */
export type Expr =
  | { k: 'num'; v: number } | { k: 'str'; v: string } | { k: 'var'; n: string }
  | { k: 'bin'; op: string; a: Expr; b: Expr } | { k: 'not'; a: Expr } | { k: 'len'; a: Expr } | { k: 'idx'; a: Expr; b: Expr }
  /** A value block defined by a language pack. `block` is "<packId>.<blockId>". */
  | { k: 'custom'; block: string; fields: Record<string, string>; inputs: Record<string, Expr> }
  | { k: 'call'; name: string; args: Expr[] };

export type Stmt = { sourceScope?: "file" | "definition" } & (
  | { id: string; kind: 'set'; name: string; value: Expr }
  | { id: string; kind: 'print'; value: Expr }
  | { id: string; kind: 'push'; name: string; value: Expr }
  | { id: string; kind: 'repeat'; times: Expr; body: Stmt[] }
  | { id: string; kind: 'if'; cond: Expr; body: Stmt[]; orelse?: Stmt[] }
  | { id: string; kind: 'while'; cond: Expr; body: Stmt[] }
  | { id: string; kind: 'for'; name: string; iterable?: boolean; from: Expr; to: Expr; body: Stmt[] }
  | { id: string; kind: 'change'; name: string; value: Expr }
  | { id: string; kind: 'break' }
  | { id: string; kind: 'continue' }
  | { id: string; kind: 'function'; name: string; params: string[]; body: Stmt[]; rust?: { visibility:string; parameters:string; result:string } }
  | { id: string; kind: 'return'; value?: Expr }
  | { id: string; kind: 'invoke'; name: string; args: Expr[] }
  /** A statement/container block defined by a language pack. */
  | { id: string; kind: 'custom'; block: string; fields: Record<string, string>; inputs: Record<string, Expr>; bodies: Record<string, Stmt[]> });
export type StmtKind = Stmt['kind'];
export type BuiltinKind = Exclude<StmtKind, 'custom' | 'function' | 'return' | 'invoke'>;
export const BUILTIN_KINDS: BuiltinKind[] = ['set', 'change', 'print', 'push', 'repeat', 'for', 'while', 'if', 'break', 'continue'];

/* ---------- language packs (JSON) ---------- */
export type VarType = 'int' | 'float' | 'str' | 'list';

/** How a language writes functions. `param` and `types` are for typed languages; `top` puts definitions above main(). */
export interface FunctionSyntax {
  def: { open: string; close?: string }; call: string; return: string; returnVoid: string;
  param?: string; noParams?: string; global?: string; types?: { int: string; float: string; str: string; void: string }; top?: boolean;
}

/** `else` is the line that separates an if body from its else body, e.g. "} else {" or "else:".
 *  `elseif` is the chained form ("elif {cond}:"). `alts` are extra spellings accepted only when reading code back. */
export interface Template { open: string; close?: string; else?: string; elseif?: string; alts?: string[] }

export interface Typing {
  /** Strict languages (C, C++, Rust) get warnings when a variable changes type or text is combined with numbers. */
  strict?: boolean;
  /** Declaration with an initial value, used when a variable is first set at the top level of the program. */
  decl?: Partial<Record<VarType, string>>;
  /** Declaration hoisted to the top of the program (needed when the first use is nested, and always for lists). */
  hoist?: Partial<Record<VarType, string | string[]>>;
  /** printf-style conversion for the {fmt} placeholder of print. */
  fmt?: Partial<Record<VarType, string>>;
  strConcat?: boolean; strEq?: string; strNe?: string; lenStr?: string;
}

export type ListSim = 'list_nested' | 'list_repeat' | 'list_new' | 'list_set' | 'list_pop' | 'list_sort' | 'list_each';
export type ArgKind = 'field' | 'name' | 'number' | 'dropdown' | 'input' | 'body' | 'code';
export interface CustomArg {
  name:string; kind:ArgKind; default?:string|number; options?:string[]; pattern?:string;
  /** Optional runtime input constraint. Unspecified inputs remain polymorphic. */
  inputType?:VarType;
}
export interface CustomBlockDef {
  id: string; category: string;
  /** Same id in every pack means the same block, so it survives a language switch. */
  portable?: boolean;
  /** A library import: written at the top of the file and listed in the project's dependencies. */
  import?: boolean;
  /** The code itself declares the names in `defines`. */
  declares?: boolean;
  /** Built from the syntax tree for code no other block covers. */
  nativeOnly?: boolean;
  dynamic?: boolean;
  topLevel?: boolean;
  shape: 'statement' | 'value' | 'container';
  /** A simulator-based prediction challenge scoped to this block. */
  lesson?: { title: string; source: string; hint: string; explanation: string };
  /** Text shown on the block; every argument appears once as {name}. */
  message: string; tooltip?: string; colour?: number | string;
  args?: CustomArg[];
  /** Code for the block. For containers `close` ends the body. */
  code: { open: string; close?: string; alts?: string[] };
  /** Extra lines (imports/includes) needed whenever the block is used. */
  needs?: string[];
  /** Name arguments this block assigns, so lints and declarations know the variable exists. */
  defines?: { arg: string; type: VarType }[];
  /** Type produced by a value block. */
  valueType?: VarType;
  /** How the step-by-step simulator treats it: "print" shows the first input/field in the console; default is "not simulated". */
  sim?: 'none' | 'assign' | 'print' | 'input' | 'declaration' | 'random_int' | 'falsey' | 'outer_assign' | 'unless' | 'times' | 'set_new' | 'set_add'
    | 'enumerate' | 'pairs' | 'insert_at' | 'keys' | 'if_some' | 'enum_def' | 'enum_member'
    | 'member_read' | 'pipe' | 'frame' | 'column_assign' | 'aggregate' | 'class' | 'member' | 'construct' | 'member_write' | 'vector_clone' | 'vector_take' | 'generic_function' | 'lifecycle' | 'address' | 'deref' | 'store' | 'with_file' | 'factor' | 'summary' | 'plot' | 'alias' | 'namespace' | 'increment' | 'decrement' | ListSim;
}

export interface HighlightConfig { keywords?: string[]; lineComment?: string; blockComment?: [string, string]; strings?: string[]; preprocessor?: boolean }
export interface CategoryDef { id: string; name: string; colour: number | string; blocks: string[] }
/** Which grammar checks this language, plus extra errors: a `node` type is reported unless it sits inside one of `within`. */
export interface SyntaxSpec { grammar: string; templateReader?:boolean; bodyNodes?:string[]; entryHeads?:string[]; indentation?: boolean; topLevel?: string; rules?: { node: string; text?:string; parent?:string; within?: string[]; message: string }[] }
export interface CollectionPolicy {
  assignment:'share'|'copy'|'move'|'fixed';
  negativeIndex?:boolean;
}
export interface LanguageConfigJSON {
  contractBase?:string;
  collections?:CollectionPolicy;
  /** JSON format revision. Independent of the author's release version. */
  schema_version?:number;
  syntax?: SyntaxSpec;
  extensions?: string[];
  id: string; name: string; version: string; fileExtension: string;
  description?: string; author?: string;
  syntaxHighlightMode?: 'javascript' | 'python' | 'c' | 'cpp' | 'plain';
  highlight?: HighlightConfig;
  indent: string; binary: string;
  /** How neutral operators (and, or, /) are spelled, and templates for not / length / index expressions. */
  /** Wraps comparisons and and/or/not when their result is stored or printed, so the language shows 0/1 like the simulator (e.g. "int({a})"). */
  boolToInt?: string;
  /** 0 for most languages; 1 for languages like Lua whose lists start at 1. Blocks always count from 0. */
  indexBase?: number;
  ops?: Record<string, string>; opTemplates?: Record<string, string>; not?: string; len?: string; idx?: string;
  /** Loop variable names handed out to repeat blocks (default i, j, k…). */
  iter?: string[];
  /** Wrapper lines (e.g. includes and `int main() {`). `{imports}` marks where block-specific imports go. */
  prelude?: string[]; postlude?: string[]; bodyIndent?: number;
  /** Extra regular expressions (matched against a trimmed line) that code reading should ignore. */
  skip?: string[];
  typing?: Typing;
  functions?: FunctionSyntax;
  /** Files a working project needs. {name} and {deps} are filled in; `std` libraries are never listed as dependencies. */
  project?: { entry: string; source: string; dependency: string; pinned?: string; packageRoot?: 'dot'; files: Record<string, string>; separator?: string; std?: string[]; imports?: boolean };
  modules?: { declare?: string; functionPrefix?: string; import: string; library: string; export?: string; header?: boolean };
  categories: CategoryDef[];
  templates: Partial<Record<BuiltinKind, Template>>;
  customBlocks?: CustomBlockDef[];
}

/* ---------- runtime ---------- */
export interface CodeLine { text: string; blockId?: string; scaffold?: boolean }
export interface VariableEntry { pointerTarget?:string; name: string; type: string; value: string; scope: string; changed: boolean; ref?: string }
export interface HeapReference { readonly ref:string }
export interface HeapObject { id: string; kind: 'array'; items: (number | string | HeapReference)[] }
export interface MemorySnapshot { variables: VariableEntry[]; heap: HeapObject[]; slotsUsed: number }
export interface TraceCall {id:number;name:string;parent?:number;depth:number;arguments:string}
export interface ExecutionStep { returned?:string; call?:TraceCall;inLoop?:boolean; plot?: readonly number[]; index: number; blockId: string; label: string; stack: string[]; memory: MemorySnapshot; output: string[] }
export type PanelId = 'exec' | 'native' | 'tasks' | 'udf' | 'projects' | 'files' | 'mem' | 'console' | 'learn' | 'quality' | 'bigo' | 'lang' | 'theme';
export interface WorkspaceLayout { swapped: boolean; split: number; dock: PanelId[] }
