import { describe, expect, it } from "vitest";
import { UdfRegistry, defaultHost } from "../src/engine/udf";

const mk = () => new UdfRegistry(defaultHost, { maxDepth: 32, maxSteps: 5000 });
const fact = { name: "fact", params: ["n"], body: "if(n <= 1, 1, n * fact(n - 1))" };

describe("UDF validation", () => {
  it("rejects bad names, collisions, duplicate params, free vars", () => {
    const r = mk();
    for (const name of ["", "1a", "a-b", "if", "while", "max"]) {
      expect(r.upsert({ name, params: [], body: "1" }).ok).toBe(false);
    }
    expect(r.upsert({ name: "f", params: ["a", "a"], body: "a" }).ok).toBe(false);
    expect(r.upsert({ name: "f", params: ["a"], body: "b" }).ok).toBe(false);
  });
  it("rejects duplicate names across ids", () => {
    const r = mk();
    expect(r.upsert({ name: "f", params: [], body: "1" }).ok).toBe(true);
    expect(r.upsert({ name: "f", params: [], body: "2" }).ok).toBe(false);
  });
});

describe("UDF execution", () => {
  it("runs recursion", () => {
    const r = mk();
    expect(r.upsert(fact).ok).toBe(true);
    expect(r.call("fact", [5])).toBe(120);
  });
  it("calls builtins and other UDFs", () => {
    const r = mk();
    r.upsert({ name: "sq", params: ["x"], body: "x * x" });
    r.upsert({ name: "h", params: ["a", "b"], body: "sqrt(sq(a) + sq(b))" });
    expect(r.call("h", [3, 4])).toBe(5);
  });
  it("reports arity, depth, type and math errors", () => {
    const r = mk();
    r.upsert(fact);
    r.upsert({ name: "inf", params: ["n"], body: "inf(n + 1)" });
    r.upsert({ name: "div", params: ["a"], body: "1 / a" });
    expect(() => r.call("fact", [])).toThrow(/expects 1 argument/);
    expect(() => r.call("inf", [0])).toThrow(/depth limit/);
    expect(() => r.call("div", [0])).toThrow(/Division by zero/);
    expect(() => r.call("div", ["x"])).toThrow(/expects numbers/);
  });
  it("test runner handles unsaved drafts with self-recursion", () => {
    const res = mk().runTests(fact, [{ args: [4], expected: 24 }, { args: [3], expected: 7 }]);
    expect(res.map((x) => x.pass)).toEqual([true, false]);
  });
});

describe("UDF import/export", () => {
  it("round-trips", () => {
    const a = mk();
    a.upsert(fact);
    const b = mk();
    const rep = b.importPack(JSON.parse(JSON.stringify(a.exportPack())));
    expect(rep.added).toEqual(["fact"]);
    expect(b.call("fact", [4])).toBe(24);
  });
  it("rejects non-packs and skips builtin collisions", () => {
    const r = mk();
    expect(() => r.importPack({})).toThrow();
    const rep = r.importPack({ format: "graft-udf-pack", version: 1, udfs: [{ name: "max", params: [], body: "1" }] });
    expect(rep.skipped).toHaveLength(1);
  });
});