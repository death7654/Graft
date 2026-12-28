import { useCallback, useEffect, useMemo, useState } from 'react';
import { BUILTIN } from '../languages/builtin';
import { validatePack, type PackReport } from '../languages/pack';
import { packStore } from '../services/tauriBridge';
import type { LanguageConfigJSON } from '../types';

export interface InstallReport extends PackReport { installed: LanguageConfigJSON[] }

/** Built-in languages plus the user's own packs, loaded from disk (desktop) or browser storage, and installable at any time. */
export function useLanguagePacks() {
  const [user, setUser] = useState<LanguageConfigJSON[]>([]);
  const [ready, setReady] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);

  useEffect(() => {
    let alive = true;
    packStore.list().then((items) => {
      const ok: LanguageConfigJSON[] = []; const bad: string[] = [];
      for (const it of items) {
        try { const r = validatePack(JSON.parse(it.text)); if (r.pack) ok.push(r.pack); else bad.push(`${it.file}: ${r.errors[0]}${r.errors.length > 1 ? ` (+${r.errors.length - 1} more)` : ''}`); }
        catch (e) { bad.push(`${it.file}: not valid JSON (${e instanceof Error ? e.message : 'parse error'})`); }
      }
      if (alive) { setUser(ok); setProblems(bad); setReady(true); }
    }).catch(() => { if (alive) setReady(true); });
    return () => { alive = false; };
  }, []);

  const langs = useMemo(() => {
    const byId = new Map(user.map((p) => [p.id, p]));
    const merged = BUILTIN.map((b) => byId.get(b.id) ?? b);
    return [...merged, ...[...byId.values()].filter((p) => !BUILTIN.some((b) => b.id === p.id))];
  }, [user]);

  /** Accepts one pack or an array of packs as JSON text. Valid packs are installed and saved even if others in the file are not. */
  const install = useCallback(async (text: string, source = 'This text'): Promise<InstallReport> => {
    let raw: unknown;
    try { raw = JSON.parse(text); } catch (e) { return { installed: [], errors: [`${source} is not valid JSON: ${e instanceof Error ? e.message : 'parse error'}`], warnings: [] }; }
    const list = Array.isArray(raw) ? raw : [raw]; const installed: LanguageConfigJSON[] = []; const errors: string[] = []; const warnings: string[] = [];
    list.forEach((item, i) => {
      const r = validatePack(item); const label = list.length > 1 ? `${source} #${i + 1}` : source;
      r.errors.forEach((e) => errors.push(`${label}: ${e}`)); r.warnings.forEach((w) => warnings.push(`${(r.pack?.name ?? label)}: ${w}`));
      if (r.pack) {
        const id = r.pack.id;
        if (installed.some(p => p.id === id)) errors.push(label + ': duplicate language id ' + id);
        else installed.push(r.pack);
      }
    });
    for (const p of installed) await packStore.save(p.id, JSON.stringify(p, null, 2));
    if (installed.length) setUser((u) => [...u.filter((x) => !installed.some((p) => p.id === x.id)), ...installed]);
    return { installed, errors, warnings };
  }, []);

  const remove = useCallback(async (id: string) => { await packStore.remove(id); setUser((u) => u.filter((p) => p.id !== id)); }, []);
  const isUser = useCallback((id: string) => user.some((p) => p.id === id), [user]);
  const isBuiltin = useCallback((id: string) => BUILTIN.some((p) => p.id === id), []);
  return { langs, ready, problems, install, remove, isUser, isBuiltin };
}
