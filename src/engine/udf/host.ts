import type { UdfHost, UdfValue } from "../../types/udf";

const n = (v: UdfValue, f: string): number => {
  if (typeof v !== "number") throw new Error(`${f} expects a number`);
  return v;
};
const s = (v: UdfValue, f: string): string => {
  if (typeof v !== "string") throw new Error(`${f} expects a string`);
  return v;
};

export const defaultHost: UdfHost = {
  keywords: new Set(["if", "else", "while", "for", "let", "return", "function", "true", "false", "null"]),
  builtins: {
    abs: (x) => Math.abs(n(x, "abs")),
    min: (a, b) => Math.min(n(a, "min"), n(b, "min")),
    max: (a, b) => Math.max(n(a, "max"), n(b, "max")),
    floor: (x) => Math.floor(n(x, "floor")),
    ceil: (x) => Math.ceil(n(x, "ceil")),
    round: (x) => Math.round(n(x, "round")),
    sqrt: (x) => Math.sqrt(n(x, "sqrt")),
    pow: (a, b) => Math.pow(n(a, "pow"), n(b, "pow")),
    len: (x) => s(x, "len").length,
    upper: (x) => s(x, "upper").toUpperCase(),
    lower: (x) => s(x, "lower").toLowerCase(),
  },
};