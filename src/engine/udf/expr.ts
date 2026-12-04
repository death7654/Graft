import type { BinOp, Expr, UdfValue } from "../../types/udf";
import { UdfError } from "./errors";

interface Tok { k: "num" | "str" | "id" | "op"; v: string; pos: number }

const TOKEN =
  /(\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|([A-Za-z_]\w*)|(\|\||&&|==|!=|<=|>=|[<>+\-*/%!(),])/y;

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  for (;;) {
    while (i < src.length && /\s/.test(src[i])) i++;
    if (i >= src.length) return out;
    TOKEN.lastIndex = i;
    const m = TOKEN.exec(src);
    if (!m) throw new UdfError("parse", `Unexpected character '${src[i]}' at position ${i}`);
    if (m[1] !== undefined) out.push({ k: "num", v: m[1], pos: i });
    else if (m[2] !== undefined) {
      const body = m[2].slice(1, -1).replace(/\\(.)/g, (_, c: string) => (c === "n" ? "\n" : c === "t" ? "\t" : c));
      out.push({ k: "str", v: body, pos: i });
    } else if (m[3] !== undefined) out.push({ k: "id", v: m[3], pos: i });
    else out.push({ k: "op", v: m[4], pos: i });
    i = TOKEN.lastIndex;
  }
}

const LEVELS: BinOp[][] = [["||"], ["&&"], ["==", "!="], ["<", "<=", ">", ">="], ["+", "-"], ["*", "/", "%"]];
const MAX_NEST = 100;

class Parser {
  private p = 0;
  private nest = 0;
  constructor(private toks: Tok[]) {}

  parse(): Expr {
    if (!this.toks.length) throw new UdfError("parse", "Body is empty");
    const e = this.level(0);
    if (this.p < this.toks.length) throw new UdfError("parse", `Unexpected '${this.toks[this.p].v}' at position ${this.toks[this.p].pos}`);
    return e;
  }
  private peek = () => this.toks[this.p];
  private isOp(v: string) { const t = this.peek(); return !!t && t.k === "op" && t.v === v; }
  private expect(v: string) {
    if (!this.isOp(v)) throw new UdfError("parse", `Expected '${v}'${this.peek() ? ` at position ${this.peek().pos}` : " at end of body"}`);
    this.p++;
  }
  private level(i: number): Expr {
    if (i === LEVELS.length) return this.unary();
    let l = this.level(i + 1);
    for (;;) {
      const t = this.peek();
      if (!t || t.k !== "op" || !LEVELS[i].includes(t.v as BinOp)) return l;
      this.p++;
      l = { t: "bin", op: t.v as BinOp, l, r: this.level(i + 1) };
    }
  }
  private unary(): Expr {
    if (++this.nest > MAX_NEST) throw new UdfError("parse", "Expression nested too deeply");
    try {
      if (this.isOp("-") || this.isOp("!")) {
        const op = this.toks[this.p++].v as "-" | "!";
        return { t: "un", op, e: this.unary() };
      }
      return this.primary();
    } finally { this.nest--; }
  }
  private primary(): Expr {
    const t = this.toks[this.p++];
    if (!t) throw new UdfError("parse", "Unexpected end of body");
    if (t.k === "num") return { t: "num", v: Number(t.v) };
    if (t.k === "str") return { t: "str", v: t.v };
    if (t.k === "id") {
      if (this.isOp("(")) {
        this.p++;
        const args: Expr[] = [];
        if (!this.isOp(")")) {
          do args.push(this.level(0)); while (this.isOp(",") && ++this.p);
        }
        this.expect(")");
        return { t: "call", name: t.v, args };
      }
      if (t.v === "true" || t.v === "false") return { t: "bool", v: t.v === "true" };
      if (t.v === "null") return { t: "null" };
      return { t: "var", name: t.v };
    }
    if (t.v === "(") { const e = this.level(0); this.expect(")"); return e; }
    throw new UdfError("parse", `Unexpected '${t.v}' at position ${t.pos}`);
  }
}

export const parseExpr = (src: string): Expr => new Parser(tokenize(src)).parse();

export function walk(e: Expr, visit: (e: Expr) => void): void {
  visit(e);
  if (e.t === "un") walk(e.e, visit);
  else if (e.t === "bin") { walk(e.l, visit); walk(e.r, visit); }
  else if (e.t === "call") e.args.forEach((a) => walk(a, visit));
}

export interface Runtime {
  call(name: string, args: UdfValue[]): UdfValue;
  tick(): void;
}

const typeName = (v: UdfValue) => (v === null ? "null" : typeof v);
const truthy = (v: UdfValue) => !(v === false || v === null || v === 0 || v === "");
const fmt = (v: UdfValue) => (v === null ? "null" : String(v));

function num(v: UdfValue, op: string): number {
  if (typeof v !== "number") throw new UdfError("type", `Operator '${op}' expects numbers, got ${typeName(v)}`);
  return v;
}

export function evaluate(e: Expr, vars: Map<string, UdfValue>, rt: Runtime): UdfValue {
  rt.tick();
  switch (e.t) {
    case "num":
    case "str":
    case "bool":
      return e.v;
    case "null":
      return null;
    case "var":
      if (!vars.has(e.name)) throw new UdfError("unknown", `Unknown variable '${e.name}'`);
      return vars.get(e.name) as UdfValue;
    case "un": {
      const v = evaluate(e.e, vars, rt);
      return e.op === "!" ? !truthy(v) : -num(v, "-");
    }
    case "call": {
      if (e.name === "if") {
        if (e.args.length !== 3) throw new UdfError("arity", `if() expects 3 arguments (cond, then, else), got ${e.args.length}`);
        return truthy(evaluate(e.args[0], vars, rt)) ? evaluate(e.args[1], vars, rt) : evaluate(e.args[2], vars, rt);
      }
      return rt.call(e.name, e.args.map((a) => evaluate(a, vars, rt)));
    }
    case "bin": {
      if (e.op === "&&") return truthy(evaluate(e.l, vars, rt)) && truthy(evaluate(e.r, vars, rt));
      if (e.op === "||") return truthy(evaluate(e.l, vars, rt)) || truthy(evaluate(e.r, vars, rt));
      const l = evaluate(e.l, vars, rt);
      const r = evaluate(e.r, vars, rt);
      switch (e.op) {
        case "==": return l === r;
        case "!=": return l !== r;
        case "+":
          return typeof l === "string" || typeof r === "string" ? fmt(l) + fmt(r) : num(l, "+") + num(r, "+");
        case "-": return num(l, "-") - num(r, "-");
        case "*": return num(l, "*") * num(r, "*");
        case "/":
        case "%": {
          const a = num(l, e.op), b = num(r, e.op);
          if (b === 0) throw new UdfError("math", "Division by zero");
          return e.op === "/" ? a / b : a % b;
        }
        default: {
          if ((typeof l === "number" && typeof r === "number") || (typeof l === "string" && typeof r === "string")) {
            return e.op === "<" ? l < r : e.op === "<=" ? l <= r : e.op === ">" ? l > r : l >= r;
          }
          throw new UdfError("type", `Cannot compare ${typeName(l)} with ${typeName(r)} using '${e.op}'`);
        }
      }
    }
  }
}