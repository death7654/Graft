export type UdfValue = number | string | boolean | null;
export type UdfReturnType = "number" | "string" | "boolean" | "any";

export type BinOp = "||" | "&&" | "==" | "!=" | "<" | "<=" | ">" | ">=" | "+" | "-" | "*" | "/" | "%";
export type Expr =
  | { t: "num"; v: number }
  | { t: "str"; v: string }
  | { t: "bool"; v: boolean }
  | { t: "null" }
  | { t: "var"; name: string }
  | { t: "un"; op: "-" | "!"; e: Expr }
  | { t: "bin"; op: BinOp; l: Expr; r: Expr }
  | { t: "call"; name: string; args: Expr[] };

export interface UdfMeta {
  description?: string;
  tags?: string[];
  createdAt: string;
  updatedAt: string;
}

export interface UdfDefinition {
  id: string;
  name: string;
  params: string[];
  body: string; // source expression; AST is derived + cached by the registry
  returns: UdfReturnType;
  meta: UdfMeta;
}

export type UdfDraft = Omit<UdfDefinition, "id" | "meta" | "returns"> & {
  id?: string;
  returns?: UdfReturnType;
  description?: string;
  tags?: string[];
};

export interface UdfPack {
  format: "graft-udf-pack";
  version: 1;
  udfs: UdfDefinition[];
}

export interface UdfTestCase {
  args: UdfValue[];
  expected?: UdfValue;
}
export interface UdfTestResult {
  args: UdfValue[];
  output?: UdfValue;
  error?: string;
  pass?: boolean; // only set when expected was provided
}

export type UdfErrorCode =
  | "name" | "param" | "parse" | "arity" | "depth" | "steps"
  | "unknown" | "type" | "math" | "builtin" | "import";

/** Adapter to the host language: pass Graft's real built-ins/keywords here. */
export interface UdfHost {
  builtins: Record<string, (...args: UdfValue[]) => UdfValue>;
  keywords: ReadonlySet<string>;
}
export interface UdfLimits {
  maxDepth: number;
  maxSteps: number;
}