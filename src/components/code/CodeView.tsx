import { useLayoutEffect, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { suggest } from '../../languages/complete';
import { SyntaxSession } from '../../languages/syntax';
import { parseCode } from '../../languages/parser';
import type { CodeLine, LanguageConfigJSON, Stmt } from '../../types';
import { ICONS, Icon } from '../layout/Icons';

import { tokenize } from '../../languages/highlight';
const hl = (t: string, l: LanguageConfigJSON): ReactNode[] => tokenize(t, l).map((k, i) => (k.cls ? <span key={i} className={k.cls}>{k.text}</span> : k.text));

interface Props { onSaveSource: (text: string) => void; files: string[]; onSelectFile: (i: number) => void; lines: CodeLine[]; activeLine: number; warnings: string[]; lang: LanguageConfigJSON; onApply: (p: Stmt[]) => void }
const PAD = 10;

/** A transparent textarea sits over a highlighted copy of the code, so you can type straight away. */
export function CodeView({ onSaveSource, files, onSelectFile, lines, activeLine, warnings, lang, onApply }: Props) {
  const [draft, setDraft] = useState<string | null>(null);
  const [caret, setCaret] = useState(0); const [sel, setSel] = useState(0);
  const [force, setForce] = useState(false); const [dismissed, setDismissed] = useState(false);
  const [scroll, setScroll] = useState({ x: 0, y: 0 }); const [cw, setCw] = useState(7.8); const [LH, setLH] = useState(22); const [GUTTER, setGutter] = useState(64); const [copied, setCopied] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null); const back = useRef<HTMLPreElement>(null); const meas = useRef<HTMLSpanElement>(null);
  const text=useMemo(()=>lines.map(l=>l.text).join('\n'),[lines]);
  const value=draft??text;
  const [height,setHeight]=useState(800);
  const draftRows=useMemo(()=>draft?.split('\n'),[draft]);
  const count=draftRows?.length??lines.length;
  const first=Math.max(0,Math.min(count-1,Math.floor(scroll.y/LH))-12);
  const end=Math.min(count,first+Math.ceil(height/LH)+26);
  useLayoutEffect(()=>{
    const t=input.current;
    if (!t) return;
    const observer=new ResizeObserver(()=>setHeight(t.clientHeight||800));
    observer.observe(t);
    return ()=>observer.disconnect();
  },[]);
  useLayoutEffect(()=>{
    const t=input.current, layer=back.current;
    if (!t||!layer) return;
    layer.scrollTop=t.scrollTop;
    layer.scrollLeft=t.scrollLeft;
    if (t.scrollTop!==scroll.y || t.scrollLeft!==scroll.x) setScroll({x:t.scrollLeft,y:t.scrollTop});
  },[first,end,scroll,value,LH]);
  const [syntax]=useState(()=>new SyntaxSession());
  const [checked,setChecked]=useState<{draft:string;lang:LanguageConfigJSON;result:ReturnType<typeof parseCode>}>();
  useEffect(()=>()=>syntax.dispose(),[syntax]);
  useEffect(()=>{
    if(draft===null||draft.length>500_000){
      syntax.dispose();
      setChecked(undefined);
      return;
    }
    const check=()=>setChecked({draft,lang,result:parseCode(draft,lang,undefined,syntax)});
    if(draft.length<12000){check();return;}
    const timer=setTimeout(check,160);
    return ()=>clearTimeout(timer);
  },[draft,lang,syntax]);
  const res=draft!==null&&draft.length>500_000
    ? {error:{line:1,msg:'Large file. Save as source to edit without block conversion.'}}
    : checked?.draft===draft&&checked?.lang===lang ? checked.result : undefined;
  const { items, start } = useMemo(() => suggest(value, caret, lang, force), [value, caret, lang, force]);
  const open = items.length > 0 && !dismissed; const cur = Math.min(sel, Math.max(items.length - 1, 0));
  const rows=Array.from({length:end-first},(_,offset)=>{
    const i=first+offset;
    const line=lines[i];
    return {i,t:draftRows?draftRows[i]:line.text,c:draftRows?'':i===activeLine?'active':/unsupported: /.test(line.text)?'unsup':line.scaffold?'scaffold':''};
  });

  useEffect(() => setDraft(null), [lang.id]);
  useEffect(() => {
    const m = () => { if (!meas.current) return; const r = meas.current.getBoundingClientRect(); setCw(r.width / 10 || 7.8); setLH(r.height || 22); if (input.current) setGutter(parseFloat(getComputedStyle(input.current).paddingLeft) || 64); };
    m(); document.fonts?.ready.then(m); const q = window.matchMedia('(pointer:coarse)'); q.addEventListener('change', m); window.addEventListener('resize', m);
    return () => { q.removeEventListener('change', m); window.removeEventListener('resize', m); };
  }, []);
  useEffect(() => { // keep the executing line in view
    const t = input.current; if (!t || draft !== null || activeLine < 0) return;
    const top = PAD + activeLine * LH; if (top < t.scrollTop) t.scrollTop = top - LH; else if (top + LH > t.scrollTop + t.clientHeight) t.scrollTop = top + LH * 2 - t.clientHeight;
  }, [activeLine]); // eslint-disable-line react-hooks/exhaustive-deps
  const copy = () => { navigator.clipboard?.writeText(value); setCopied(true); window.setTimeout(() => setCopied(false), 1500); };
  const indent = () => { const t = input.current; if (t) edit(t.selectionStart, t.selectionEnd, lang.indent, t.selectionStart + lang.indent.length); };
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
        <b className="pane-label">Code</b>
        {files.length > 1 ? <select className="output-choice" aria-label="Generated file" value="0" disabled={draft !== null}
          onChange={e => onSelectFile(Number(e.target.value))}>
          {files.map((name, i) => <option key={i} value={i}>{name}</option>)}
        </select> : <span className="tab">{files[0]}</span>}
        {draft !== null && <span className="badge hide-sm">Modified</span>}
        {warnings.length > 0 && <span className="badge warn" title={warnings.join('\n')}><Icon d={ICONS.warning} size={12} /> {warnings.length} unsupported</span>}
        <span className="spacer" />
        <button className="touch-only" title="Insert indent" aria-label="Insert indent" onClick={indent}><Icon d={ICONS.tab} size={16} /></button>
        <button className="ibtn" title="Copy code" onClick={copy}><Icon d={copied ? ICONS.check : ICONS.copy} size={16} /><span>{copied ? 'Copied' : 'Copy'}</span></button>
        {draft !== null && <><button className="ibtn" onClick={() => setDraft(null)}><Icon d={ICONS.reset} size={16} /><span>Revert</span></button>
          <button className="btn" title="Keep a separate editable file without converting to blocks" onClick={() => onSaveSource(value)}>Save as source</button>
          <button className="primary ibtn" disabled={!res?.prog} title="Ctrl+Enter" onClick={apply}><Icon d={ICONS.apply} size={16} /><span>Apply to blocks</span></button></>}
      </div>
      <div className="ed">
        <pre ref={back} className="ed-back" aria-hidden><div style={{height:first*LH}}/>{rows.map(r => <div key={r.i} className={`ln ${r.c}`}><span className="no">{r.i + 1}</span><code>{hl(r.t, lang)}{r.t === '' && ' '}</code></div>)}<div style={{height:(count-end)*LH}}/></pre>
        <textarea ref={input} className="ed-input" value={value} spellCheck={false} wrap="off" autoCapitalize="off" autoCorrect="off" aria-label="Code editor"
          onChange={(e) => { setDraft(e.target.value); setCaret(e.target.selectionStart); setDismissed(false); setForce(false); }}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart)} onKeyDown={keys}
          onScroll={(e) => { const t = e.currentTarget; if (back.current) { back.current.scrollTop = t.scrollTop; back.current.scrollLeft = t.scrollLeft; } setScroll({ x: t.scrollLeft, y: t.scrollTop }); }}
          onBlur={() => setDismissed(true)} onFocus={() => setDismissed(false)} />
        {open && <div className="ac" role="listbox" style={{ left: Math.max(4, GUTTER + col * cw - scroll.x), top: PAD + (ln + 1) * LH - scroll.y }}>
          {items.map((s, i) => <button key={s.label + i} role="option" aria-selected={i === cur} className={i === cur ? 'on' : ''}
            onMouseDown={(e) => e.preventDefault()} onClick={() => accept(i)}>{s.label}<small>{s.detail}</small></button>)}</div>}
        <span ref={meas} className="measure" aria-hidden>0000000000</span>
      </div>
      {draft !== null && <div className={`status ${res?.error ? 'bad' : 'ok'}`}>{!res ? 'Checking edits...' : res.error ? `Line ${res.error.line}: ${res.error.msg}` : 'Looks good. Press Ctrl+Enter to turn this into blocks.'}</div>}
    </div>
  );
}
