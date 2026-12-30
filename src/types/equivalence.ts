// Ignore UI identity and property order while retaining custom fields named "id".
export function canonical(value: unknown): string {
  return JSON.stringify(value,(_,v) => {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return v;
    return Object.fromEntries(Object.keys(v).sort().filter(k => !(k === 'id' && typeof v.kind === 'string')).map(k=>[k,v[k]]));
  });
}
