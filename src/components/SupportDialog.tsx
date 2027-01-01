import {useEffect,useRef,useState} from 'react';
import {redact,verifyNotice,type Bulletin} from '../services/support';
import {saveText} from '../services/tauriBridge';
import {appVersion,versionOrder} from '../languages/bundle';

const slot='graft.notice.v1';
export function SupportDialog({close}:{close:()=>void}){
  const ref=useRef<HTMLDialogElement>(null);
  const [kind,setKind]=useState('Feedback'),[message,setMessage]=useState('');
  const [notice,setNotice]=useState<Bulletin>(),[status,setStatus]=useState('');
  const [busy,setBusy]=useState(true);
  const key=import.meta.env.VITE_GRAFT_RELEASE_JWK;
  const report=JSON.stringify({kind,version:appVersion,message:redact(message)},null,2);
  useEffect(()=>{
    const el=ref.current!;
    el.showModal();
    let live=true;
    void (async()=>{
      try{
        const raw=localStorage.getItem(slot);
        if(raw){const n=await verifyNotice(raw,key);if(live)setNotice(n);}
      }catch{if(live)setStatus('Saved notice unavailable or untrusted.');}
      finally{if(live)setBusy(false);}
    })();
    return ()=>{live=false;el.close();};
  },[key]);
  async function load(file:File){
    setBusy(true);
    try{
      if(file.size>200000)throw Error('Notice too large.');
      const raw=await file.text(),next=await verifyNotice(raw,key);
      if(notice&&versionOrder(next.version,notice.version)<0)throw Error('Older notice rejected.');
      localStorage.setItem(slot,raw);setNotice(next);setStatus('Verified and saved on this device.');
    }catch(e){setStatus(String(e));}
    finally{setBusy(false);}
  }
  return <dialog ref={ref} className="graft-dialog" onCancel={close} aria-labelledby="support-title"
    style={{width:'min(36rem,94vw)',maxHeight:'85dvh',overflow:'auto',overflowWrap:'anywhere'}}>
    <h2 id="support-title">Feedback and updates</h2>
    <label>Report type <select value={kind} onChange={e=>setKind(e.target.value)}><option>Feedback</option><option>Bug report</option></select></label>
    <p>Describe what happened without private data. Check the preview before sharing. Automatic redaction can miss secrets.</p>
    <textarea aria-label="Your report" style={{width:'100%'}} rows={4} maxLength={4000} value={message} onChange={e=>setMessage(e.target.value)}/>
    <h3>Local preview</h3><pre style={{whiteSpace:'pre-wrap'}}>{report}</pre>
    <button className="btn" disabled={!message.trim()} onClick={()=>void saveText('graft-report.json',report).catch(()=>setStatus('Export failed.'))}>Export report</button>
    <p>Nothing is sent. Share the file yourself only if you choose.</p>
    <h3>Offline release notes and help</h3>
    <p>Graft {appVersion}. Import a signed notice to update local help. This never installs software.</p>
    {key?<label>Import signed notice <input type="file" accept=".json" disabled={busy} onChange={e=>{
      const file=e.target.files?.[0];e.target.value='';if(file)void load(file);
    }}/></label>:<p>No publisher key configured for this build.</p>}
    <p role="status">{status}</p>
    {notice&&<section><h3>{versionOrder(notice.version,appVersion)>0?'Update available':'Release'} {notice.version}</h3>
      <p>{notice.notes}</p><details><summary>Updated help</summary><div style={{whiteSpace:'pre-wrap'}}>{notice.docs}</div></details></section>}
    <button className="btn" onClick={close}>Close</button>
  </dialog>;
}
