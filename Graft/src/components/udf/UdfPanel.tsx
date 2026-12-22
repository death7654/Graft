import { useMemo, useState } from "react";
import type { UdfDefinition, UdfTestCase, UdfValue } from "../../types/udf";
import type { useUdfs } from "../../hooks/useUdfs";
import type { UdfLanguageAdapter } from "../../engine/udf/adapter";

type Api = ReturnType<typeof useUdfs>;
const blank = { id: undefined as string | undefined, name: "", params: "", body: "", description: "" };

/** One case per line: `[5] => 120` (expected optional). */
function parseCases(text: string): { cases: UdfTestCase[]; error?: string } {
  const cases: UdfTestCase[] = [];
  for (const [i, line] of text.split("\n").entries()) {
    if (!line.trim()) continue;
    const [a, ...rest] = line.split("=>");
    try {
      const args = JSON.parse(a);
      if (!Array.isArray(args)) throw new Error("args must be a JSON array");
      const c: UdfTestCase = { args: args as UdfValue[] };
      if (rest.length) c.expected = JSON.parse(rest.join("=>"));
      cases.push(c);
    } catch (e) {
      return { cases, error: `Line ${i + 1}: ${e instanceof Error ? e.message : e}` };
    }
  }
  return { cases };
}

export function UdfPanel({ api, onUse, adapter, languageName }: { api: Api; onUse: (u: UdfDefinition) => string | null; adapter: UdfLanguageAdapter; languageName: string }) {
  const [form, setForm] = useState(blank);
  const [tests, setTests] = useState("[5]\n[0] => 1");
  const [msgs, setMsgs] = useState<{ kind: "err" | "ok" | "warn"; text: string }[]>([]);

  const params = form.params.split(",").map((p) => p.trim()).filter(Boolean);
  const draft = { id: form.id, name: form.name.trim(), params, body: form.body, description: form.description || undefined };

  const live = useMemo(() => {
    const parsed = parseCases(tests);
    const validation = api.registry.validate(draft);
    return { parsed, validation, results: parsed.error ? [] : api.registry.runTests(draft, parsed.cases) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form, tests, api.udfs]);

  // Advice only: the same function may be fine after switching language.
  const languageNotes = draft.name && !live.validation.errors.length ? adapter.validateFunction(draft) : [];

  const edit = (u: UdfDefinition) => {
    setForm({ id: u.id, name: u.name, params: u.params.join(", "), body: u.body, description: u.meta.description ?? "" });
    setMsgs([]);
  };

  const save = () => {
    const r = api.save(draft);
    if (!r.ok) return setMsgs(r.errors.map((text) => ({ kind: "err", text })));
    setForm({ ...form, id: r.udf.id });
    const problem = onUse(r.udf);
    setMsgs([{ kind: problem ? "err" : "ok", text: problem ?? `Saved ${r.udf.name}() and added its blocks` }, ...r.warnings.map((text) => ({ kind: "warn" as const, text }))]);
  };

  const del = (u: UdfDefinition) => {
    const r = api.remove(u.id);
    if (form.id === u.id) setForm(blank);
    setMsgs([
      { kind: "ok", text: `Deleted ${u.name}()` },
      ...(r.dependents.length ? [{ kind: "warn" as const, text: `Still referenced by: ${r.dependents.join(", ")}` }] : []),
    ]);
  };

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(api.registry.exportPack(), null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "graft-udfs.json";
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const importJson = async (file?: File) => {
    if (!file) return;
    try {
      const r = api.importPack(JSON.parse(await file.text()));
      setMsgs([
        { kind: "ok", text: `Imported: ${r.added.length} added, ${r.updated.length} updated` },
        ...r.skipped.map((s) => ({ kind: "err" as const, text: `Skipped ${s.name}: ${s.reason}` })),
      ]);
    } catch (e) {
      setMsgs([{ kind: "err", text: e instanceof Error ? e.message : String(e) }]);
    }
  };

  const color = { err: "#c0392b", ok: "#27ae60", warn: "#b9770e" };
  const box: React.CSSProperties = { display: "block", width: "100%", boxSizing: "border-box", marginBottom: 8, fontFamily: "monospace" };

  return (
    <section style={{ display: "flex", gap: 16, padding: 12 }}>
      <aside style={{ width: 220 }}>
        <h3>Functions ({api.udfs.length})</h3>
        <button onClick={() => { setForm(blank); setMsgs([]); }}>+ New</button>{" "}
        <button onClick={exportJson} disabled={!api.udfs.length}>Export</button>{" "}
        <label style={{ cursor: "pointer", textDecoration: "underline" }}>
          Import<input type="file" accept="application/json" hidden onChange={(e) => { importJson(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
        <ul style={{ listStyle: "none", padding: 0 }}>
          {api.udfs.map((u) => (
            <li key={u.id} style={{ margin: "6px 0", fontWeight: u.id === form.id ? 700 : 400 }}>
              <a href="#" onClick={(e) => { e.preventDefault(); edit(u); }}>{u.name}({u.params.join(", ")})</a>{" "}
              <button onClick={() => del(u)} aria-label={`Delete ${u.name}`}>×</button>
            </li>
          ))}
        </ul>
      </aside>

      <div style={{ flex: 1, minWidth: 0 }}>
        <h3>{form.id ? "Edit function" : "New function"}</h3>
        <input style={box} placeholder="name (e.g. fact)" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <input style={box} placeholder="params, comma-separated (e.g. n)" value={form.params} onChange={(e) => setForm({ ...form, params: e.target.value })} />
        <textarea style={box} rows={3} placeholder="body expression, e.g. if(n <= 1, 1, n * fact(n - 1))" value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} />
        <input style={box} placeholder="description (optional)" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
        <button onClick={save} disabled={live.validation.errors.length > 0}>Save</button>

        {live.validation.errors.map((t) => <div key={t} style={{ color: color.err }}>{t}</div>)}
        {live.validation.warnings.map((t) => <div key={t} style={{ color: color.warn }}>{t}</div>)}
        {languageNotes.map((t) => <div key={t} style={{ color: color.warn }}>In {languageName}: {t}</div>)}
        {msgs.map((m, i) => <div key={i} style={{ color: color[m.kind] }}>{m.text}</div>)}

        <h4>Test runner</h4>
        <textarea style={box} rows={4} value={tests} onChange={(e) => setTests(e.target.value)} placeholder={"[5] => 120"} />
        {live.parsed.error && <div style={{ color: color.err }}>{live.parsed.error}</div>}
        <table style={{ borderCollapse: "collapse", width: "100%" }}>
          <tbody>
            {live.results.map((r, i) => (
              <tr key={i}>
                <td style={{ fontFamily: "monospace" }}>{JSON.stringify(r.args)}</td>
                <td style={{ fontFamily: "monospace", color: r.error ? color.err : undefined }}>
                  {r.error ?? JSON.stringify(r.output)}
                </td>
                <td>{r.pass === undefined ? "" : r.pass ? "✓" : "✗"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}