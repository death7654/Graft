export type Expr = { k: 'num'; v: number } | { k: 'var'; n: string } | { k: 'bin'; op: string; a: Expr; b: Expr };
export type Stmt =
  | { id: string; kind: 'set'; name: string; value: Expr }
  | { id: string; kind: 'print'; value: Expr }
  | { id: string; kind: 'push'; name: string; value: Expr }
  | { id: string; kind: 'repeat'; times: Expr; body: Stmt[] }
  | { id: string; kind: 'if'; cond: Expr; body: Stmt[] };
export type StmtKind = Stmt['kind'];
export interface Template { open: string; close?: string }
export interface LanguageConfigJSON {
  id: string; name: string; version: string; fileExtension: string;
  syntaxHighlightMode: 'javascript' | 'python' | 'c';
  indent: string; binary: string;
  categories: { id: string; name: string; colour: number; blocks: string[] }[];
  templates: Partial<Record<StmtKind, Template>>;
}
export interface CodeLine { text: string; blockId?: string }
export interface VariableEntry { name: string; type: string; value: string; scope: string; changed: boolean; ref?: string }
export interface HeapObject { id: string; kind: 'array'; items: number[] }
export interface MemorySnapshot { variables: VariableEntry[]; heap: HeapObject[]; slotsUsed: number }
export interface ExecutionStep { index: number; blockId: string; label: string; stack: string[]; memory: MemorySnapshot; output: string[] }
export type PanelId = 'exec' | 'mem' | 'console' | 'learn' | 'quality' | 'bigo' | 'lang' | 'theme';
export interface WorkspaceLayout { swapped: boolean; split: number; dock: PanelId[] }
