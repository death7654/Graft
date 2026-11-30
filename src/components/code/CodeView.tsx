import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { suggest } from '../../languages/complete';
import { parseCode } from '../../languages/parser';
import type { CodeLine, LanguageConfigJSON, Stmt } from '../../types';

const hl = (t: string): ReactNode[] => t.split(/(\/\/.*|#.*|\b\d+\b|\b(?:let|var|int|for|if|range|in)\b)/).map((p, i) =>
  p.startsWith('//') || p.startsWith('#') ? <span key={i} className="tk-c">{p}</span> : /^\d+$/.test(p) ? <span key={i} className="tk-n">{p}</span>
  : /^(let|var|int|for|if|range|in)$/.test(p) ? <span key={i} className="tk-k">{p}</span> : p);

interface Props { lines: CodeLine[]; activeLine: number; warnings: string[]; lang: LanguageConfigJSON; onApply: (p: Stmt[]) => void }
const LH = 22, PAD = 10, GUTTER = 64;

/** A transparent textarea sits over a highlighted copy of the code, so you can type straight away. */
export function CodeView({ lines, activeLine, warnings, lang, onApply }: Props) {
  const [draft, setDraft] = useState<string | null>(null);
  const [caret, setCaret] = useState(0); const [sel, setSel] = useState(0);
  const [force, setForce] = useState(false); const [dismissed, setDismissed] = useState(false);
  const [scroll, setScroll] = useState({ x: 0, y: 0 }); const [cw, setCw] = useState(7.8);
  const input = useRef<HTMLTextAreaElement>(null); const back = useRef<HTMLPreElement>(null); const meas = useRef<HTMLSpanElement>(null);
  const text = lines.map((l) => l.text).join('\n'); const value = draft ?? text;
  const res = useMemo(() => (draft === null ? null : parseCode(draft, lang)), [draft, lang]);
  const { items, start } = useMemo(() => suggest(value, caret, lang, force), [value, caret, lang, force]);
  const open = items.length > 0 && !dismissed; const cur = Math.min(sel, Math.max(items.length - 1, 0));
  const rows = draft === null ? lines.map((l, i) => ({ t: l.text, c: i === activeLine ? 'active' : l.text.includes('// unsupported') ? 'unsup' : '' })) : draft.split('\n').map((t) => ({ t, c: '' }));

  useEffect(() => setDraft(null), [lang.id]);
  useEffect(() => { const m = () => meas.current && setCw(meas.current.getBoundingClientRect().width / 10 || 7.8); m(); document.fonts?.ready.then(m); }, []);
  useEffect(() => setSel(0), [items.length, start]);

  const edit = (from: number, to: number, ins: string, pos: number) => {
    setDraft(value.slice(0, from) + ins + value.slice(to)); setDismissed(false); setForce(false);
    requestAnimationFrame(() => { input.current?.setSelectionRange(pos, pos); setCaret(pos); });
  };
  const accept = (i: number) => { const s = items[i]; if (s) edit(start, caret, s.insert, start + s.cursor); };
  const apply = () => { if (res?.prog) { onApply(res.prog); setDraft(null); } };

  const keys = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const t = e.currentTarget; const a = t.selectionStart, b = t.selectionEnd;
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); apply(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key === ' ') { e.preventDefault(); setForce(true); setDismissed(false); return; }
    if (open) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setSel((cur + 1) % items.length); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setSel((cur - 1 + items.length) % items.length); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); accept(cur); return; }
      if (e.key === 'Escape') { e.preventDefault(); setDismissed(true); return; }
    }
    if (e.key === 'Tab') { e.preventDefault(); edit(a, b, lang.indent, a + lang.indent.length); }
    else if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      const line = value.slice(value.lastIndexOf('\n', a - 1) + 1, a); const ind = line.match(/^\s*/)![0] + (/[{:]\s*$/.test(line) ? lang.indent : '');
      edit(a, b, `\n${ind}`, a + 1 + ind.length);
    }
  };

  const before = value.slice(0, start); const ln = before.split('\n').length - 1; const col = start - (before.lastIndexOf('\n') + 1);
  return (
    <div className="codeview col">
      <div className="tabstrip">
        <span className="tab">{`program.${lang.fileExtension}`}</span>
        <span className="badge">{draft === null ? 'Click and type to edit' : 'Unapplied changes'}</span>
        {warnings.length > 0 && <span className="badge warn" title={warnings.join('\n')}>{warnings.length} unsupported</span>}
        <span className="spacer" />
        <button onClick={() => navigator.clipboard?.writeText(value)}>Copy</button>
        {draft !== null && <><button onClick={() => setDraft(null)}>Revert</button>
          <button className="primary" disabled={!res?.prog} title="Ctrl+Enter" onClick={apply}>Apply to blocks</button></>}
      </div>
      <div className="ed">
        <pre ref={back} className="ed-back" aria-hidden>{rows.map((r, i) => <div key={i} className={`ln ${r.c}`}><span className="no">{i + 1}</span><code>{hl(r.t) }{r.t === '' && ' '}</code></div>)}</pre>
        <textarea ref={input} className="ed-input" value={value} spellCheck={false} autoCapitalize="off" autoCorrect="off" aria-label="Code editor"
          onChange={(e) => { setDraft(e.target.value); setCaret(e.target.selectionStart); setDismissed(false); setForce(false); }}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart)} onKeyDown={keys}
          onScroll={(e) => { const t = e.currentTarget; if (back.current) { back.current.scrollTop = t.scrollTop; back.current.scrollLeft = t.scrollLeft; } setScroll({ x: t.scrollLeft, y: t.scrollTop }); }}
          onBlur={() => setDismissed(true)} onFocus={() => setDismissed(false)} />
        {open && <div className="ac" role="listbox" style={{ left: Math.max(4, GUTTER + col * cw - scroll.x), top: PAD + (ln + 1) * LH - scroll.y }}>
          {items.map((s, i) => <button key={s.label + i} role="option" aria-selected={i === cur} className={i === cur ? 'on' : ''}
            onMouseDown={(e) => e.preventDefault()} onClick={() => accept(i)}>{s.label}<small>{s.detail}</small></button>)}</div>}
        <span ref={meas} className="measure" aria-hidden>0000000000</span>
      </div>
      {draft !== null && <div className={`status ${res?.error ? 'bad' : 'ok'}`}>{res?.error ? `Line ${res.error.line}: ${res.error.msg}` : 'Looks good. Press Ctrl+Enter to turn this into blocks.'}</div>}
    </div>
  );
}
