import type {
  Expr, UdfDefinition, UdfDraft, UdfHost, UdfLimits, UdfPack, UdfTestCase, UdfTestResult, UdfValue,
} from "../../types/udf";
import { UdfError } from "./errors";
import { evaluate, parseExpr, walk, type Runtime } from "./expr";

export const DEFAULT_LIMITS: UdfLimits = { maxDepth: 64, maxSteps: 200_000 };
const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
const RESERVED = ["if", "true", "false", "null"];
const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const isValue = (v: unknown): v is UdfValue =>
  v === null || ["number", "string", "boolean"].includes(typeof v);

interface Entry { def: UdfDefinition; ast: Expr }
interface RunState { depth: number; steps: number; overlay?: Entry }

export interface Validation { errors: string[]; warnings: string[]; ast?: Expr }
export type UpsertResult =
  | { ok: true; udf: UdfDefinition; warnings: string[] }
  | { ok: false; errors: string[] };
export interface ImportReport { added: string[]; updated: string[]; skipped: { name: string; reason: string }[] }

export class UdfRegistry {
  private entries = new Map<string, Entry>();
  private byName = new Map<string, string>();

  constructor(private host: UdfHost, private limits: UdfLimits = DEFAULT_LIMITS) {}

  list(): UdfDefinition[] {
    return [...this.entries.values()].map((e) => e.def).sort((a, b) => a.name.localeCompare(b.name));
  }
  get(id: string) { return this.entries.get(id)?.def; }
  getByName(name: string) { const id = this.byName.get(name); return id ? this.entries.get(id)?.def : undefined; }

  /** UDFs whose bodies call `name`. */
  dependentsOf(name: string, exceptId?: string): string[] {
    const out: string[] = [];
    for (const { def, ast } of this.entries.values()) {
      if (def.id === exceptId) continue;
      let hit = false;
      walk(ast, (e) => { if (e.t === "call" && e.name === name) hit = true; });
      if (hit) out.push(def.name);
    }
    return out;
  }

  validate(d: UdfDraft): Validation {
    const errors: string[] = [];
    const warnings: string[] = [];
    const name = d.name ?? "";

    if (!name.trim()) errors.push("Name is required.");
    else if (!IDENT.test(name)) errors.push(`'${name}' is not a valid name (letters, digits, underscore; cannot start with a digit).`);
    else if (name.length > 64) errors.push("Name is longer than 64 characters.");
    else if (RESERVED.includes(name) || this.host.keywords.has(name)) errors.push(`'${name}' is a reserved keyword.`);
    else if (has(this.host.builtins, name)) errors.push(`'${name}' collides with a built-in function.`);
    else {
      const other = this.byName.get(name);
      if (other && other !== d.id) errors.push(`A function named '${name}' already exists.`);
    }

    if (d.params.length > 16) errors.push("At most 16 parameters are allowed.");
    const seen = new Set<string>();
    for (const p of d.params) {
      if (!IDENT.test(p)) errors.push(`Invalid parameter name '${p}'.`);
      else if (RESERVED.includes(p) || this.host.keywords.has(p)) errors.push(`Parameter '${p}' is a reserved keyword.`);
      else if (seen.has(p)) errors.push(`Duplicate parameter '${p}'.`);
      seen.add(p);
    }

    let ast: Expr | undefined;
    try { ast = parseExpr(d.body ?? ""); }
    catch (e) { errors.push(e instanceof UdfError ? `Body: ${e.message}` : String(e)); }

    if (ast) {
      walk(ast, (e) => {
        if (e.t === "var" && !seen.has(e.name)) errors.push(`Body uses undefined variable '${e.name}'.`);
        if (e.t !== "call" || e.name === "if") return;
        const self = e.name === d.name;
        const udf = self ? undefined : this.getByName(e.name);
        const arity = self ? d.params.length : udf?.params.length;
        if (arity !== undefined) {
          if (e.args.length !== arity) errors.push(`${e.name}() takes ${arity} argument(s), body calls it with ${e.args.length}.`);
        } else if (!has(this.host.builtins, e.name)) warnings.push(`Unknown function '${e.name}' (will fail at runtime unless defined later).`);
      });
    }
    return { errors: [...new Set(errors)], warnings: [...new Set(warnings)], ast };
  }

  upsert(d: UdfDraft, opts: { quiet?: boolean } = {}): UpsertResult {
    const v = this.validate(d);
    if (v.errors.length || !v.ast) return { ok: false, errors: v.errors };
    const now = new Date().toISOString();
    const prev = d.id ? this.entries.get(d.id) : undefined;
    const def: UdfDefinition = {
      id: d.id ?? crypto.randomUUID(),
      name: d.name,
      params: [...d.params],
      body: d.body,
      returns: d.returns ?? "any",
      meta: { description: d.description, tags: d.tags, createdAt: prev?.def.meta.createdAt ?? now, updatedAt: now },
    };
    const warnings = opts.quiet ? [] : [...v.warnings];
    if (prev) {
      this.byName.delete(prev.def.name);
      if (prev.def.name !== def.name) {
        const deps = this.dependentsOf(prev.def.name, def.id);
        if (deps.length) warnings.push(`Renamed: ${deps.join(", ")} still call '${prev.def.name}'.`);
      }
    }
    this.entries.set(def.id, { def, ast: v.ast });
    this.byName.set(def.name, def.id);
    return { ok: true, udf: def, warnings };
  }

  remove(id: string): { removed: boolean; dependents: string[] } {
    const e = this.entries.get(id);
    if (!e) return { removed: false, dependents: [] };
    this.entries.delete(id);
    this.byName.delete(e.def.name);
    return { removed: true, dependents: this.dependentsOf(e.def.name) };
  }

  /** Call a registered UDF. Throws UdfError. */
  call(name: string, args: UdfValue[]): UdfValue {
    return this.dispatch(name, args, { depth: 0, steps: 0 });
  }

  /** Run cases against an (optionally unsaved) draft. */
  runTests(d: UdfDraft, cases: UdfTestCase[]): UdfTestResult[] {
    const v = this.validate(d);
    if (v.errors.length || !v.ast) {
      return cases.map((c) => ({ args: c.args, error: v.errors.join(" "), pass: c.expected === undefined ? undefined : false }));
    }
    const entry: Entry = {
      ast: v.ast,
      def: { id: d.id ?? "__draft__", name: d.name, params: d.params, body: d.body, returns: d.returns ?? "any", meta: { createdAt: "", updatedAt: "" } },
    };
    return cases.map((c) => {
      try {
        const output = this.invoke(entry, c.args, { depth: 0, steps: 0, overlay: entry });
        return { args: c.args, output, pass: c.expected === undefined ? undefined : output === c.expected };
      } catch (e) {
        return { args: c.args, error: e instanceof Error ? e.message : String(e), pass: c.expected === undefined ? undefined : false };
      }
    });
  }

  exportPack(ids?: string[]): UdfPack {
    const udfs = this.list().filter((u) => !ids || ids.includes(u.id));
    return { format: "graft-udf-pack", version: 1, udfs };
  }

  /** Same-name functions are replaced (or skipped when overwrite=false). */
  importPack(raw: unknown, overwrite = true): ImportReport {
    const p = raw as Partial<UdfPack> | null;
    if (!p || p.format !== "graft-udf-pack" || p.version !== 1 || !Array.isArray(p.udfs)) {
      throw new UdfError("import", "Not a graft-udf-pack (version 1) file.");
    }
    const report: ImportReport = { added: [], updated: [], skipped: [] };
    for (const u of p.udfs as Partial<UdfDefinition>[]) {
      const name = typeof u?.name === "string" ? u.name : "(unnamed)";
      if (!Array.isArray(u?.params) || u.params.some((x) => typeof x !== "string") || typeof u?.body !== "string") {
        report.skipped.push({ name, reason: "Malformed entry." });
        continue;
      }
      const existing = this.getByName(name);
      if (existing && !overwrite) { report.skipped.push({ name, reason: "Already exists." }); continue; }
      const id = existing?.id ?? (u.id && !this.entries.has(u.id) ? u.id : undefined);
      const res = this.upsert(
        { id, name, params: u.params, body: u.body, returns: u.returns, description: u.meta?.description, tags: u.meta?.tags },
        { quiet: true },
      );
      if (res.ok) (existing ? report.updated : report.added).push(name);
      else report.skipped.push({ name, reason: res.errors.join(" ") });
    }
    return report;
  }

  // ---- execution ----
  private dispatch(name: string, args: UdfValue[], st: RunState): UdfValue {
    const entry = st.overlay && st.overlay.def.name === name ? st.overlay : this.entries.get(this.byName.get(name) ?? "");
    if (entry) return this.invoke(entry, args, st);
    if (has(this.host.builtins, name)) {
      try {
        const out = this.host.builtins[name](...args);
        if (!isValue(out)) throw new Error("returned an unsupported value");
        return out;
      } catch (e) {
        if (e instanceof UdfError) throw e;
        throw new UdfError("builtin", `${name}(): ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    throw new UdfError("unknown", `Unknown function '${name}'`);
  }

  private invoke({ def, ast }: Entry, args: UdfValue[], st: RunState): UdfValue {
    if (args.length !== def.params.length) {
      throw new UdfError("arity", `${def.name}(${def.params.join(", ")}) expects ${def.params.length} argument(s), got ${args.length}`);
    }
    if (st.depth >= this.limits.maxDepth) {
      throw new UdfError("depth", `Call depth limit (${this.limits.maxDepth}) exceeded in ${def.name}() — possible infinite recursion`);
    }
    const rt: Runtime = {
      tick: () => { if (++st.steps > this.limits.maxSteps) throw new UdfError("steps", `Step limit (${this.limits.maxSteps}) exceeded`); },
      call: (n, a) => this.dispatch(n, a, st),
    };
    st.depth++;
    try {
      const out = evaluate(ast, new Map(def.params.map((p, i) => [p, args[i]])), rt);
      if (def.returns !== "any" && typeof out !== def.returns) {
        throw new UdfError("type", `${def.name}() is declared to return ${def.returns} but returned ${out === null ? "null" : typeof out}`);
      }
      return out;
    } finally { st.depth--; }
  }
}