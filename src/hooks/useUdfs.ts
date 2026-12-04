import { useCallback, useState } from "react";
import type { UdfDraft, UdfHost } from "../types/udf";
import { UdfRegistry, defaultHost } from "../engine/udf";

const KEY = "graft.udfs.v1";

function create(host: UdfHost): UdfRegistry {
  const reg = new UdfRegistry(host);
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) reg.importPack(JSON.parse(raw));
  } catch { /* corrupt storage: start empty */ }
  return reg;
}

/** Pass Graft's real host (built-ins + keywords) to integrate with the language. */
export function useUdfs(host: UdfHost = defaultHost) {
  const [registry] = useState(() => create(host));
  const [, setVersion] = useState(0);

  const commit = useCallback(() => {
    try { localStorage.setItem(KEY, JSON.stringify(registry.exportPack())); } catch { /* quota/private mode */ }
    setVersion((v) => v + 1);
  }, [registry]);

  return {
    registry,
    udfs: registry.list(),
    save: (d: UdfDraft) => { const r = registry.upsert(d); if (r.ok) commit(); return r; },
    remove: (id: string) => { const r = registry.remove(id); if (r.removed) commit(); return r; },
    importPack: (raw: unknown, overwrite = true) => { const r = registry.importPack(raw, overwrite); commit(); return r; },
  };
}