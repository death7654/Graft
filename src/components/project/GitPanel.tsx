import {GitBlocks} from './GitBlocks';
import {useEffect,useRef,useState} from 'react';
import {localGit,canRunNative,type GitRepo,type GitPreview,type GitEdit} from '../../services/tauriBridge';
import './git.css';

type Review=GitPreview & {action:GitEdit;path:string;resolve:boolean};

export function GitPanel({dirty}:{dirty:boolean}){
  const [open,show]=useState(false);
  if(!canRunNative())return <p className="hint">Local Git is available in the desktop app.</p>;
  return <><button className="btn" onClick={()=>show(true)}>Local Git</button>
    {open&&<GitDialog close={()=>show(false)} dirty={dirty}/>}</>;
}

export function GitDialog({close,dirty}:{close:()=>void;dirty:boolean}){
  const modal=useRef<HTMLDialogElement>(null);
  const [repo,setRepo]=useState<GitRepo>();
  const [review,setReview]=useState<Review>();
  const [message,write]=useState('');
  const [busy,wait]=useState(false);
  const [error,report]=useState('');
  const [query,filter]=useState('');
  const [limit,more]=useState(80);
  const live=useRef(false);
  const session=useRef<number|undefined>(undefined);
  useEffect(()=>{
    live.current=true;
    modal.current?.showModal();
    return ()=>{
      live.current=false;
      if(session.current)void localGit.close(session.current).catch(()=>{});
    };
  },[]);
  async function perform(job:()=>Promise<void>){
    if(busy)return;
    wait(true);report('');setReview(undefined);
    try{await job();}catch(e){report(String(e));}finally{wait(false);}
  }
  function pick(){
    void perform(async()=>{
      const result=await localGit.pick();
      if(!result)return;
      if(!live.current){await localGit.close(result.session);return;}
      session.current=result.session;
      setRepo(result);filter('');more(80);write('');
    });
  }
  function inspect(action:GitEdit,path='',resolve=false){
    if(!repo)return;
    void perform(async()=>setReview({...await localGit.review(repo.session,action,path),action,path,resolve}));
  }
  function apply(){
    if(!repo||!review||review.blocked)return;
    void perform(async()=>{
      setRepo(await localGit.apply(repo.session,review.action,review.path,review.revision,message));
      if(review.action==='commit')write('');
    });
  }
  const rows=repo?.changes.filter(c=>c.path.toLowerCase().includes(query.toLowerCase()))??[];
  const conflicts=repo?.changes.filter(c=>c.conflict).length??0;
  const staged=repo?.changes.filter(c=>!c.conflict&&![' ','?'].includes(c.xy[0])).length??0;
  const commit=review?.action==='commit';
  return <dialog ref={modal} className="graft-dialog git-dialog" aria-label="Local Git" onCancel={e=>{e.preventDefault();if(!busy)close();}}>
    <header><strong>Local Git</strong><button className="btn" disabled={busy} onClick={close}>Close</button></header>
    <p>Choose a trusted repository root. Git may run configured filters and hooks. Git uses this repository’s on-disk state.</p>
    {dirty&&<p role="status">Unsaved Graft edits are excluded. Save first to include them.</p>}
    <nav><button className="btn" disabled={busy} onClick={pick}>Choose repository</button>
      {repo&&<><button className="btn" disabled={busy} onClick={()=>void perform(async()=>setRepo(await localGit.refresh(repo.session)))}>Refresh</button>
        <button className="btn" disabled={busy||!!conflicts||!staged} onClick={()=>inspect('commit')}>Review staged ({staged})</button></>}
      {busy&&<span role="status">Git in progress…</span>}
    </nav>
    {error&&<p role="alert">{error} Refresh before retrying.</p>}
    {repo&&<>
      <h3>{repo.branch} · {repo.changes.length} changes · {conflicts} conflicts</h3>
      <small>{repo.root}</small>
      <div className="git-grid">
        <section>
          <input aria-label="Filter Git files" placeholder="Filter files" value={query} onChange={e=>{filter(e.target.value);more(80);}}/>
          {!rows.length&&<p>{repo.changes.length?'No matching files':'Working tree clean'}</p>}
          {rows.slice(0,limit).map(c=><article key={c.path}>
            <code>{c.xy} {c.path}</code>
            {c.conflict?<button className="btn" disabled={busy} onClick={()=>inspect('stage',c.path,true)}>Review conflict</button>:<>
              {c.xy[1]!==' '&&<button className="btn" disabled={busy} onClick={()=>inspect('stage',c.path)}>Working diff</button>}
              {![' ','?'].includes(c.xy[0])&&<button className="btn" disabled={busy} onClick={()=>inspect('unstage',c.path)}>Staged diff</button>}
            </>}
          </article>)}
          {rows.length>limit&&<button className="btn" onClick={()=>more(limit+80)}>Show more files</button>}
        </section>
        <section>
          {!review?<><h3>Recent commits</h3><pre>{repo.history||'No commits yet'}</pre></>:<>
            <h3>{commit?'All staged changes':review.path}</h3>
            {review.resolve&&<p>Save your resolution on disk, then refresh and review the working file. Staging accepts its current contents or deletion.</p>}
            {review.sides&&<GitBlocks path={review.path} sides={review.sides}/>}
            <pre tabIndex={0} aria-label="Git preview">{review.text||'(Empty file)'}</pre>
            {review.blocked&&<p role="alert">{review.blocked}</p>}
            {commit&&<label>Commit message<input value={message} maxLength={4096} onChange={e=>write(e.target.value)}/></label>}
            <button className="primary" disabled={busy||!!review.blocked||(commit&&!message.trim())} onClick={apply}>
              {commit?'Commit all staged locally':review.resolve?'Stage resolution':review.action==='stage'?'Stage file':'Unstage file'}</button>
          </>}
        </section>
      </div>
    </>}
  </dialog>;
}
