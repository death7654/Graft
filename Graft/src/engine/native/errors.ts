import type { CodeLine } from '../../types';

/** Plain-language version of a failure to start a tool. */
export function explainError(e: unknown, command: string): string {
  const text = String(e);
  if (!command.trim()) return 'Choose a compiler or interpreter first.';
  if (text.includes('NOT_FOUND:')) return `"${command}" was not found on this computer. Install it, or enter its full path above. (Restart Graft after installing so it can see the new program.)`;
  return text;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Finds the block behind the error: looks for "path:12" or "path\", line 12" in the tool's messages. */
export function errorBlock(stderr: string, files: { path: string; lines: CodeLine[] }[], pick: 'first' | 'last' = 'first'): string | undefined {
  const hits: { row: string; lines: CodeLine[]; line: number }[] = [];
  for (const row of stderr.split('\n')) {
    for (const f of files) {
      const path = esc(f.path).replace(/\//g, '[\\\\/]');
      const m = new RegExp(`(?<![\\w.-])${path}(?:"?, line |:)(\\d+)`).exec(row);
      if (m) hits.push({ row, lines: f.lines, line: Number(m[1]) });
    }
  }
  const hit = pick === 'last' ? hits[hits.length - 1] : hits.find((h) => h.row.includes('error')) ?? hits[0];
  if (!hit) return undefined;
  for (let i = Math.min(hit.line, hit.lines.length) - 1; i >= 0; i--) if (hit.lines[i]?.blockId) return hit.lines[i].blockId;
  return undefined;
}
