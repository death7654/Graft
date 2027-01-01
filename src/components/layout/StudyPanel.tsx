import {useEffect,useRef,useState,useMemo,type DependencyList} from 'react';
import {openStudyPanel} from '../../services/tauriBridge';

type Content={title:string;text:string};
export function useStudyPanel(read:()=>Content,deps:DependencyList){
  const [id,set]=useState('');
  const content=useMemo(()=>id?read():{title:'',text:''},[id,...deps]);
  const [error,warn]=useState('');
  const latest=useRef(content);latest.current=content;
  const channel=useRef<BroadcastChannel|null>(null);
  useEffect(()=>{
    if(!id)return;
    const link=new BroadcastChannel(id);
    channel.current=link;
    link.onmessage=e=>{
      if(e.data==='ready')link.postMessage(latest.current);
      if(e.data==='closed')set('');
    };
    void openStudyPanel(id).catch(e=>{warn(String(e));set('');});
    return ()=>{link.postMessage('end');link.close();channel.current=null;};
  },[id]);
  useEffect(()=>{channel.current?.postMessage(content);},[content.title,content.text]);
  return {error,active:!!id,toggle:()=>{
    warn('');
    if(!('BroadcastChannel' in window)){warn('This webview cannot mirror panels.');return;}
    if(id){set('');void openStudyPanel('').catch(e=>warn(String(e)));return;}
    set('study-'+crypto.randomUUID());
  }};
}
export function StudyPanel({id}:{id:string}){
  const [data,set]=useState<Content>({title:'Graft',text:'Connecting to workspace…'});
  useEffect(()=>{
    const channel=new BroadcastChannel(id);
    channel.onmessage=e=>{
      if(e.data==='end'){set({title:'Disconnected',text:''});window.close();}
      else if(typeof e.data?.text==='string')set(e.data);
    };
    channel.postMessage('ready');
    const closed=()=>channel.postMessage('closed');
    window.addEventListener('pagehide',closed);
    return ()=>{window.removeEventListener('pagehide',closed);channel.close();};
  },[id]);
  return <main className="study-window"><h1>{data.title}</h1><small>Read-only workspace mirror</small><pre>{data.text}</pre></main>;
}
