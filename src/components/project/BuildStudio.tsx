import {useEffect,useMemo,useRef,useState} from 'react';
import {buildArgs,discover,type Folder} from '../../services/buildProfiles';
import {terminal,canRunNative} from '../../services/tauriBridge';
import './studio.css';

export function BuildStudio({close}:{close:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  const live=useRef(false),session=useRef<number|undefined>(undefined);
  const [root,setRoot]=useState<Folder>();
  const [mode,setMode]=useState('Build');
  const [index,select]=useState(0);
  const [config,configure]=useState('Debug');
  const [target,choose]=useState('');
  const [command,edit]=useState('');
  const [input,write]=useState('');
  const [output,print]=useState('');
  const [busy,wait]=useState(false);
  const [status,report]=useState('');
  const [history,remember]=useState<string[]>([]);
  const profiles=useMemo(()=>root?discover(root):[],[root]);
  const profile=profiles[index];
  const shell=mode==='Terminal';
  const folder=profile?.folder??'';
  const program=shell?root?.shell:root?.tools.find(([name])=>name===profile?.tool)?.[1];
  const args=shell?[/powershell\.exe$/i.test(program??'')?'-NoProfile':'-c',...(/powershell\.exe$/i.test(program??'')?['-NonInteractive','-Command']:[]),command]:
    profile?buildArgs(profile.tool,config,target,mode==='Configure'):[];
  useEffect(()=>{
    live.current=true;
    dialog.current?.showModal();
    function release(){
      live.current=false;
      if(session.current)void terminal.close(session.current).catch(()=>{});
      session.current=undefined;
    }
    window.addEventListener('pagehide',release);
    return ()=>{window.removeEventListener('pagehide',release);release();};
  },[]);
  async function pick(){
    wait(true);
    try{
      const next=await terminal.pick();
      if(!next)return;
      if(!live.current){await terminal.close(next.session);return;}
      session.current=next.session;setRoot(next);select(0);choose('');edit('');write('');remember([]);
      print('');report('');setMode(next.manifests.length?'Build':'Terminal');
    }catch(e){report(String(e));}finally{wait(false);}
  }
  async function run(){
    if(!program||!root||busy)return;
    wait(true);print('');report('Waiting for approval or completion');
    let unlisten:(()=>void)|undefined;
    try{
      unlisten=await terminal.listen(root.session,chunk=>{
        if(live.current)print(old=>(old+chunk).slice(-131072));
      });
      if(!live.current)return;
      if(shell)remember([command,...history.filter(s=>s!==command)].slice(0,12));
      const result=await terminal.run(root.session,folder,program,args,input);
      print(result.stdout+(result.stderr?'\n'+result.stderr:''));
      report(result.code===null?'Stopped or interrupted':'Exit code '+result.code);
    }catch(e){report(String(e));}finally{unlisten?.();wait(false);}
  }
  return <dialog ref={dialog} onCancel={close} className="graft-dialog project-studio" aria-label="Build and terminal">
    <button className="btn" style={{float:'right'}} onClick={close}>Close</button>
    <h2>Build and terminal</h2>
    {!canRunNative()?<p>Open the desktop app to select a local build folder.</p>:<>
      <button className="btn" disabled={busy} onClick={pick}>Choose folder on disk</button>
      <p>Uses files on disk. Save edits first. Only run commands and build scripts you trust.</p>
    </>}
    {root&&<>
      <fieldset disabled={busy}>
        <label>Working folder<select value={index} onChange={e=>{select(+e.target.value);choose('');setMode(+e.target.value<profiles.length?'Build':'Terminal');}}>
          {profiles.map((p,i)=><option key={p.path} value={i}>{p.path}</option>)}
          <option value={profiles.length}>Root terminal</option>
        </select></label>
        <div>{[...(profile?.tool==='cmake'?['Configure']:[]),...(profile?['Build']:[]),'Terminal'].map(m=>
          <button type="button" className="btn" key={m} aria-pressed={mode===m} onClick={()=>setMode(m)}>{m}</button>)}</div>
        {profile&&!shell&&<>
          <label>Profile<select value={config} onChange={e=>configure(e.target.value)}><option>Debug</option><option>Release</option></select></label>
          {mode==='Build'&&<label>Target<select value={target} onChange={e=>choose(e.target.value)}>
            <option value="">Default</option>{profile.targets.map(t=><option key={t}>{t}</option>)}
          </select></label>}
          {profile.tool==='cmake'&&<small>Configure the selected profile before its first build.</small>}
          <details open><summary>Dependency graph · {profile.edges.length} links</summary>
            <p>Includes · {profile.includes.join(', ')||'None detected'}</p>
            <p>Libraries · {profile.libraries.join(', ')||'None detected'}</p>
            <DependencyGraph key={profile.path} edges={profile.edges} root={profile.path}/>
            {profile.issues.slice(0,30).map(issue=><p key={issue}>{issue}</p>)}
            <small>Static manifest scan. Generated files, package availability and conditional targets require the build tool.</small>
          </details>
        </>}
        {shell&&<>
          <label>Shell command<textarea rows={3} value={command} onChange={e=>edit(e.target.value)} maxLength={4000}/></label>
          <small>Each command starts a new shell. Use standard input below for programs that read a fixed response.</small>
          {!!history.length&&<select aria-label="Recall command" value="" onChange={e=>edit(e.target.value)}><option value="">Session history</option>{history.map(h=><option key={h}>{h}</option>)}</select>}
        </>}
        <label>Standard input<textarea rows={2} value={input} onChange={e=>write(e.target.value)} maxLength={8192}/></label>
      </fieldset>
      <details><summary>Detected tools</summary>{root.tools.map(([name,path])=><p key={name}>{name} · {path}</p>)}</details>
      {root.partial&&<p>Folder scan limited. Some files were omitted.</p>}
      <pre>{root.path+(folder?'/'+folder:'')+'\n'+(program?JSON.stringify([program,...args]):'Required tool unavailable')}</pre>
      <button className="btn" disabled={busy||!program||shell&&!command.trim()} onClick={run}>Review and run</button>
      <button className="btn" disabled={!busy} onClick={()=>void terminal.close(root.session,false).catch(e=>report(String(e)))}>Stop</button>
      <small>5 minute limit · 64 KiB per output stream</small>
    </>}
    <p role="status">{status}</p>
    {output&&<pre tabIndex={0}>{output}</pre>}
  </dialog>;
}


function DependencyGraph({edges,root}:{edges:[string,string][];root:string}){
  const [node,focus]=useState(root);
  const [limit,expand]=useState(25);
  const links=useMemo(()=>{
    const from=new Set<string>(),to=new Set<string>();
    for(const [a,b] of edges){
      if(a===node)to.add(b);
      if(b===node)from.add(a);
    }
    return {from:[...from],to:[...to]};
  },[edges,node]);
  function select(next:string){focus(next);expand(25);}
  const column=(title:string,items:string[])=><section>
    <small>{title} · {items.length}</small>
    {items.slice(0,limit).map(item=><button className="btn" key={item} onClick={()=>select(item)}>{item}</button>)}
    {items.length>limit&&<button className="btn" onClick={()=>expand(n=>n+25)}>Show more</button>}
  </section>;
  return <div>
    <button className="btn" disabled={node===root} onClick={()=>select(root)}>Return to manifest</button>
    <div className="dependency-map">{column('Used by',links.from)}
      <strong>→ {node} →</strong>{column('Depends on',links.to)}</div>
  </div>;
}
