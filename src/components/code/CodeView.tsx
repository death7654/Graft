import {editorAnalysis,type EditorAnalysis} from '../../languages/editorAnalysis';
import type {BlockPresenceReport} from '../../languages/contracts';
import { useLayoutEffect, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { suggest,type CompletionIndex } from '../../languages/complete';
import { SyntaxSession } from '../../languages/syntax';
import {validateBlockReport,editorServer,editorLsp} from '../../services/tauriBridge';
import {position,hoverText,serverSuggestions} from '../../languages/editorLsp';
import {sourceIR,type SourceRecord} from '../../languages/sourceIR';
import type { CodeLine, LanguageConfigJSON, Stmt } from '../../types';
import { ICONS, Icon } from '../layout/Icons';

import { tokenize } from '../../languages/highlight';
const hl = (t: string, l: LanguageConfigJSON): ReactNode[] => tokenize(t, l).map((k, i) => (k.cls ? <span key={i} className={k.cls}>{k.text}</span> : k.text));

interface Props { recovered?:import('../../services/editorDrafts').EditorDraft;
  onPickLine?:(index:number)=>void;
  onDraftChange?:(text:string|null,caret:number)=>void; appliedSource?:SourceRecord; completions?:CompletionIndex; onSaveSource: (text: string) => void|boolean; files: string[]; onSelectFile: (i: number) => void; lines: CodeLine[]; activeLine: number; warnings: string[]; lang: LanguageConfigJSON; onApply: (p: Stmt[],hasMain:boolean|undefined,source:SourceRecord) => void }
const PAD = 10;

/** A transparent textarea sits over a highlighted copy of the code, so you can type straight away. */
export function CodeView({ onPickLine,recovered,onDraftChange,appliedSource,completions,onSaveSource, files, onSelectFile, lines, activeLine, warnings, lang, onApply }: Props) {
  const [draft, updateDraft] = useState<string | null>(recovered?.text??null);
  const [restored,setRestored]=useState(!!recovered);
  const setDraft=(text:string|null,pos=0)=>{
    updateDraft(text);
    setRestored(false);
    onDraftChange?.(text,pos);
  };
  const [caret, setCaret] = useState(recovered?.caret??0); const [sel, setSel] = useState(0);
  const [force, setForce] = useState(false); const [dismissed, setDismissed] = useState(!!recovered);
  const [scroll, setScroll] = useState({ x: 0, y: 0 }); const [cw, setCw] = useState(7.8); const [LH, setLH] = useState(22); const [GUTTER, setGutter] = useState(64); const [copied, setCopied] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null); const back = useRef<HTMLPreElement>(null); const meas = useRef<HTMLSpanElement>(null);
  const text=useMemo(()=>lines.map(l=>l.text).join('\n'),[lines]);
  const value=draft??text;
  const starts=useMemo(()=>{
    let position=0;
    return lines.map(line=>{const start=position;position+=line.text.length+1;return start;});
  },[lines]);
  const pickLine=(t:HTMLTextAreaElement)=>{
    if(draft!==null||t.value!==text||!onPickLine)return;
    let low=0,high=starts.length;
    while(low<high){
      const mid=(low+high)>>>1;
      if(starts[mid]<=t.selectionStart)low=mid+1;
      else high=mid;
    }
    onPickLine(low-1);
  };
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
  const [strict,setStrict]=useState(false);
  const [syntax]=useState(()=>new SyntaxSession());
  const [checked,setChecked]=useState<EditorAnalysis&{draft:string;lang:LanguageConfigJSON}>();
  const worker=useRef<Worker|null>(null);
  const sequence=useRef(0);
  useEffect(()=>()=>{syntax.dispose();worker.current?.terminate();worker.current=null;},[syntax]);
  useEffect(()=>{
    if(draft===null||draft.length>500_000){
      syntax.dispose();
      setChecked(undefined);
      return;
    }
    setChecked(undefined);
    setValidationError('');
    const check=()=>{
      const doc=sourceIR(draft,lang,{path:files[0],strict_manifest:strict},syntax);
      setChecked({draft,lang,...editorAnalysis(doc)});
    };
    if(draft.length<12000&&typeof Worker==='undefined'){check();return;}
    const ticket=++sequence.current;
    const timer=setTimeout(()=>{
      if(typeof Worker==='undefined'){check();return;}
      try{
        const w=worker.current??=new Worker(new URL('../../languages/editor.worker.ts',import.meta.url),{type:'module'});
        w.onmessage=({data})=>{
          if(data.ticket!==ticket)return;
          if(data.error){check();return;}
          setChecked({draft,lang,result:data.result,learning:data.learning,mapping:data.mapping,ordinals:data.ordinals});
        };
        w.onerror=()=>{w.terminate();worker.current=null;check();};
        w.postMessage({ticket,source:draft,lang,path:files[0],strict_manifest:strict});
      }catch{check();}
    },draft.length<12000?60:160);
    return ()=>{
      clearTimeout(timer);
      if(worker.current){worker.current.onmessage=null;worker.current.onerror=null;}
    };
  },[draft,lang,syntax,strict,files[0]]);
  const res=draft!==null&&draft.length>500_000
    ? {prog:undefined,error:{line:1,msg:'Large file. Save as source to edit without block conversion.'}}
    : checked?.draft===draft&&checked?.lang===lang ? checked.result : undefined;
  const [composing,setComposing]=useState(false);
  const {items:local,start,end:replaceEnd}=useMemo(()=>suggest(value,caret,lang,force,completions),[value,caret,lang,force,completions]);
  const server=editorServer(lang.id);
  const requestId=useRef(0);
  const [assist,setAssist]=useState<{message:string;items?:typeof local;busy?:boolean}>();
  const items=assist?.items??local;
  const clearAssist=()=>{requestId.current++;setAssist(undefined);};
  useLayoutEffect(()=>{
    clearAssist();
    return ()=>{requestId.current++;};
  },[value,caret,files[0],lang.id,composing]);
  const lookup=async(hover:boolean)=>{
    if(!server||composing||assist?.busy)return;
    input.current?.focus();
    setDismissed(true);
    if(value.length>512000){setAssist({message:'Language tools support up to 512 KB'});return;}
    const id=++requestId.current;
    const {line,character}=position(value,caret);
    setAssist({message:'Asking '+server+'…',busy:true});
    try{
      const reply=await editorLsp(lang.id,value,line,character,hover);
      if(id!==requestId.current)return;
      if(hover){setAssist({message:hoverText(reply)||'No symbol information here.'});return;}
      const result=serverSuggestions(reply,value,start,caret,replaceEnd,suggest(value,caret,lang,true,completions).items);
      setAssist({message:result.count?server+' · '+result.count+' suggestions':'No simple server suggestions. Try Ctrl+Space for local suggestions.',items:result.items});
      setSel(0);setForce(true);setDismissed(false);
    }catch(error){
      if(id===requestId.current)setAssist({message:String(error)+' · Ctrl+Space for local suggestions'});
    }
  };
  const open = items.length > 0 && !dismissed && !composing && (draft!==null||force); const cur = Math.min(sel, Math.max(items.length - 1, 0));
  const rows=Array.from({length:end-first},(_,offset)=>{
    const i=first+offset;
    const line=lines[i];
    return {i,t:draftRows?draftRows[i]:line.text,c:draftRows?'':i===activeLine?'active':/unsupported: /.test(line.text)?'unsup':line.scaffold?'scaffold':''};
  });


  useEffect(() => {
    const m = () => { if (!meas.current) return; const r = meas.current.getBoundingClientRect(); setCw(r.width / 10 || 7.8); setLH(r.height || 22); if (input.current) setGutter(parseFloat(getComputedStyle(input.current).paddingLeft) || 64); };
    const observer=new ResizeObserver(m);
    if(meas.current)observer.observe(meas.current);
    m(); document.fonts?.ready.then(m); const q = window.matchMedia('(pointer:coarse)'); q.addEventListener('change', m); window.addEventListener('resize', m);
    return () => { observer.disconnect();q.removeEventListener('change', m); window.removeEventListener('resize', m); };
  }, []);
  useEffect(() => { // keep the executing line in view
    const t = input.current; if (!t || draft !== null || activeLine < 0) return;
    const top = PAD + activeLine * LH; if (top < t.scrollTop) t.scrollTop = top - LH; else if (top + LH > t.scrollTop + t.clientHeight) t.scrollTop = top + LH * 2 - t.clientHeight;
  }, [activeLine]); // eslint-disable-line react-hooks/exhaustive-deps
  const copy = () => { navigator.clipboard?.writeText(value); setCopied(true); window.setTimeout(() => setCopied(false), 1500); };
  const indent = () => { const t = input.current; if (t) edit(t.selectionStart, t.selectionEnd, lang.indent, t.selectionStart + lang.indent.length); };
  useEffect(() => setSel(0), [items.length, start]);
  useLayoutEffect(()=>{if(open)document.getElementById('graft-option-'+cur)?.scrollIntoView?.({block:'nearest'});},[open,cur]);

  const pendingSelection=useRef<number|null>(recovered?.caret??null);
  useLayoutEffect(()=>{
    const pos=pendingSelection.current;
    if(pos!==null){
      pendingSelection.current=null;
      input.current?.setSelectionRange(pos,pos);
    }
  });
  const edit = (from: number, to: number, ins: string, pos: number) => {
    setDraft(value.slice(0, from) + ins + value.slice(to),pos); setDismissed(false); setForce(false);
    pendingSelection.current=pos;setCaret(pos);
  };
  const accept = (i: number) => { const s = items[i]; if(s){edit(start,replaceEnd,s.insert,start+s.cursor);setDismissed(true);} };
  const [validationError,setValidationError]=useState('');
  const current=useRef(res);
  current.current=res;
  useEffect(()=>{current.current=res;return ()=>{current.current=undefined;};},[res]);
  const apply = async () => {
    if(!res?.prog||!('report' in res))return;
    if(strict){
      try{await validateBlockReport(res.report);}
      catch(e){setValidationError(String(e));return;}
    }
    if(current.current!==res||!checked)return;
    try{
      onApply(res.prog,res.report.tier!=='FallbackLexical'?!!res.report.present_counts.Entrypoint:undefined,
        {version:2,path:res.report.normalized_path,language:lang.id,text:checked.draft,ordinals:checked.ordinals});
      setDraft(null);
    }catch(error){setValidationError(String(error));}
  };

  const keys = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if(composing||e.nativeEvent.isComposing)return;
    const t = e.currentTarget; const a = t.selectionStart, b = t.selectionEnd;
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); apply(); return; }
    if(server&&(e.key==='F1'||((e.ctrlKey||e.metaKey)&&e.altKey&&e.key===' '))){
      e.preventDefault();void lookup(e.key==='F1');return;
    }
    if(assist&&e.key==='Escape'){e.preventDefault();clearAssist();setDismissed(true);return;}
    if ((e.ctrlKey || e.metaKey) && e.key === ' ') { e.preventDefault(); clearAssist();setForce(true); setDismissed(false); return; }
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
        {draft !== null && <span className="badge hide-sm">{restored?'Restored draft':'Modified'}</span>}
        {warnings.length > 0 && <span className="badge warn" title={warnings.join('\n')}><Icon d={ICONS.warning} size={12} /> {warnings.length} unsupported</span>}
        <span className="spacer" />
        {server&&<>
          <button className="btn" disabled={assist?.busy} title={`Run local ${server} on this buffer for completions (Ctrl+Alt+Space)`} onClick={()=>void lookup(false)}>Complete</button>
          <button className="btn" disabled={assist?.busy} title={`Run local ${server} for symbol information (F1)`} onClick={()=>void lookup(true)}>Inspect</button>
        </>}
        <button className="touch-only" title="Insert indent" aria-label="Insert indent" onClick={indent}><Icon d={ICONS.tab} size={16} /></button>
        <button className="ibtn" title="Copy code" onClick={copy}><Icon d={copied ? ICONS.check : ICONS.copy} size={16} /><span>{copied ? 'Copied' : 'Copy'}</span></button>
        {draft===null&&appliedSource?.version===2&&appliedSource.language===lang.id&&
          typeof appliedSource.text==='string'&&appliedSource.text!==text&&
          <button className="btn" title="Open the last applied text as a draft. Later block edits stay unchanged until you apply it." onClick={()=>setDraft(appliedSource.text)}>Last applied source</button>}
        {draft !== null && <><button className="ibtn" onClick={() => setDraft(null)}><Icon d={ICONS.reset} size={16} /><span>Revert</span></button>
          <button className="btn" title="Keep a separate editable file without converting to blocks" onClick={() => {if(onSaveSource(value)!==false)setDraft(null);}}>Save as source</button>
          <button className="primary ibtn" disabled={!res?.prog} title="Ctrl+Enter" onClick={apply}><Icon d={ICONS.apply} size={16} /><span>Apply to blocks</span></button></>}
      </div>
      {assist&&<div className="contract-status"><span role="status" style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{assist.message}</span>
        <button className="btn" onClick={()=>{clearAssist();input.current?.focus();setDismissed(true);}}>Dismiss</button></div>}
      <div className="ed">
        <pre ref={back} className="ed-back" aria-hidden><div style={{height:first*LH}}/>{rows.map(r => <div key={r.i} className={`ln ${r.c}`}><span className="no">{r.i + 1}</span><code>{hl(r.t, lang)}{r.t === '' && ' '}</code></div>)}<div style={{height:(count-end)*LH}}/></pre>
        <textarea ref={input} className="ed-input" value={value} spellCheck={false} wrap="off" autoCapitalize="off" autoCorrect="off" aria-label="Code editor"
          aria-autocomplete="list" aria-controls={open?"graft-ac":undefined} aria-activedescendant={open?"graft-option-"+cur:undefined}
          onCompositionStart={()=>setComposing(true)} onCompositionEnd={()=>setComposing(false)}
          onChange={(e) => { setDraft(e.target.value,e.target.selectionStart); setSel(0);setCaret(e.target.selectionStart); setDismissed(false); setForce(false); }}
          onClick={e=>pickLine(e.currentTarget)} onSelect={e=>{const t=e.currentTarget;pickLine(t);if(t.selectionEnd!==t.selectionStart)setDismissed(true);setCaret(t.selectionStart);}} onKeyDown={keys}
          onScroll={(e) => { const t = e.currentTarget; if (back.current) { back.current.scrollTop = t.scrollTop; back.current.scrollLeft = t.scrollLeft; } setScroll({ x: t.scrollLeft, y: t.scrollTop }); }}
          onBlur={() => {setDismissed(true);if(assist?.busy)clearAssist();}} onFocus={() => setDismissed(false)} />
        {open && <div className="ac" id="graft-ac" role="listbox" aria-label="Suggestions" style={{
          overflowY:'auto',maxHeight:Math.min(245,height*.48),
          left:Math.max(4,Math.min((input.current?.clientWidth??400)-366,GUTTER+col*cw-scroll.x)),
          top:PAD+(ln+1)*LH-scroll.y,
          transform:PAD+(ln+1)*LH-scroll.y>height*.51?'translateY(calc(-100% - '+LH+'px))':undefined}}>
          {items.map((s, i) => <button key={s.label + i} role="option" tabIndex={-1} id={"graft-option-"+i} aria-selected={i === cur} className={i === cur ? 'on' : ''}
            onMouseDown={(e) => e.preventDefault()} onClick={() => accept(i)}>{s.label}<small>{s.detail}</small></button>)}</div>}
        <span ref={meas} className="measure" aria-hidden>0000000000</span>
      </div>
      {draft!==null&&<div className="contract-status">
        {validationError&&<span role="alert">{validationError}</span>}
        <label><input type="checkbox" checked={strict} onChange={e=>setStrict(e.target.checked)}/> Strict manifest</label>
        {res&&'report' in res&&<Structure report={res.report} strict={strict} learning={checked?.learning} mapping={checked?.mapping}
          jump={(start,end)=>{
            const t=input.current;
            if(!t)return;
            t.focus();
            t.setSelectionRange(start,end);
            t.scrollTop=Math.max(0,(value.slice(0,start).split('\n').length-3)*LH);
            setCaret(start);
            setDismissed(true);
          }}/>}
      </div>}
      {draft !== null && <div className={`status ${res?.error ? 'bad' : 'ok'}`}>{restored?'Recovered locally. Review before applying. ':''}{!res ? 'Checking edits...' : res.error ? `Line ${res.error.line}: ${res.error.msg}` : 'Looks good. Press Ctrl+Enter to turn this into blocks.'}</div>}
    </div>
  );
}

function Structure({report,strict,learning,mapping,jump}:{report:BlockPresenceReport;strict:boolean;
  learning?:EditorAnalysis['learning'];mapping?:EditorAnalysis['mapping'];jump:(start:number,end:number)=>void}){
  const [open,setOpen]=useState(false);
  const [limit,setLimit]=useState(30);
  const threads=report.udf_block_threads;
  return <>
    {strict&&report.diagnostics[0]&&<div role="status">{report.diagnostics[0]}</div>}
    <details onToggle={e=>setOpen(e.currentTarget.open)}>
      <summary>{report.tier} / {threads.length} function threads
        {!!mapping?.total&&' / '+mapping.total+' source mapping '+(mapping.total===1?'note':'notes')}
      </summary>
      {open&&<>
        {mapping&&mapping.total>0&&<section>
          <strong>Source mapping ({mapping.notes.length} of {mapping.total})</strong>
          {mapping.notes.map(({message,start,end},i)=><div key={i}>
            {start!==undefined&&end!==undefined&&<button className="btn" onClick={()=>jump(start,end)}>Show source</button>} {message}
          </div>)}
        </section>}
        {learning&&learning.notes.length>0&&<section>
          <strong>Language notes ({learning.notes.length} of {learning.total})</strong>
          {learning.notes.map(note=><div key={note.start+'-'+note.end}>
            <button className="btn" onClick={()=>jump(note.start,note.end)}>Show source</button> {note.message}
          </div>)}
        </section>}
        {report.diagnostics.slice(strict?1:0).map((msg,i)=><div key={i}>{msg}</div>)}
        {[report.main_blocks,...threads.slice(0,limit).map(t=>t.blocks)].map((blocks,i)=>
          blocks.length>0&&<section key={blocks[0].thread_id}><strong>{i?'Function '+blocks[0].name:'File scope'}</strong>
            {blocks.map(b=><div key={b.symbol_id}>
              {typeof b.role==='string'?b.role:b.role.CustomBlock} / {b.name} / line {b.span.start.line}
              {!!b.features.length&&<small> / {[...new Set(b.features.map(f=>f.id.replace(/_/g,' ')+(f.detail?' ('+f.detail+')':'')))].join(', ')}</small>}
            </div>)}
          </section>)}
        {threads.length>limit&&<button onClick={()=>setLimit(n=>n+30)}>More functions</button>}
      </>}
    </details>
  </>;
}
