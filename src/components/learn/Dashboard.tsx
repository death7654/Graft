import {lessons} from './curriculum';
import type {LanguageConfigJSON} from '../../types';
import {useEffect,useRef,useState} from 'react';
import {experiences,type Experience} from '../layout/Geometry';
import {Icon,ICONS} from '../layout/Icons';
import {SAMPLES} from '../../languages/samplePrograms';
import './dashboard.css';

export type HomePage='Home'|'Examples'|'Workspace';
export const homeActions={
  workspace:{label:'Tour the workspace',icon:'split'},
  tour:{label:'Connect blocks',icon:'blocks'},
  tutorial:{label:'First program',icon:'learn'},
  lessons:{label:'Continue lessons',icon:'tasks'},
  create:{label:'New workspace',icon:'file'},
  folder:{label:'Open folder',icon:'projects'},
  help:{label:'Help & glossary',icon:'findProject'}
} as const;
export type HomeAction=keyof typeof homeActions;
const modes={
  Beginner:['Blocks first','Build with blocks and watch the output. Open the tutorial when you need a hand.'],
  Intermediate:['Blocks and code','Read the code as you change blocks. Step through the program to see what each line does.'],
  Professional:['Code first','Start in the editor with output collapsed. Open Native Run for compiler and debugger settings.']
};
interface Props {
  language?:LanguageConfigJSON;
  initial:HomePage;
  current?:Experience;
  project:string;
  recent:{label:string;detail?:string;onClick:()=>void}[];
  close:()=>void;
  apply:(value?:Experience)=>void;
  action:(id:HomeAction)=>void;
  example:(index:number)=>void;
}
export default function Dashboard({language,initial,current,project,recent,close,apply,action,example}:Props){
  const [resume]=useState(()=>{
    if(!language)return;
    try{
      const key='graft-course-v1:'+language.id;
      const saved=JSON.parse(localStorage.getItem(key)??'[]');
      const path=lessons(language);
      const title=path.find(l=>l.id===localStorage.getItem(key+':resume'))?.title;
      if(!title||!Array.isArray(saved))return;
      return {title,total:path.length,count:path.filter(l=>saved.includes(l.id)).length};
    }catch{return;}
  });
  const dialog=useRef<HTMLDialogElement>(null);
  const [page,visit]=useState(initial);
  const [mode,preview]=useState<Experience>(current??'Beginner');
  const [filter,search]=useState('');
  useEffect(()=>{
    const el=dialog.current!;
    el.showModal();
    return ()=>el.close();
  },[]);
  const matches=SAMPLES.map((item,index)=>({...item,index})).filter(item=>
    [item.title,item.goal,item.level].join(' ').toLowerCase().includes(filter.toLowerCase().trim()));
  const run=(fn:()=>void)=>{close();fn();};
  return <dialog ref={dialog} className="studio-home" aria-label="Graft home" onCancel={close}
    onKeyDown={e=>{e.stopPropagation();if(e.key==='Escape'){e.preventDefault();close();}}}>
    <header>
      {(['Home','Examples','Workspace'] as const).map(tab=><button key={tab} aria-pressed={page===tab} onClick={()=>visit(tab)}>{tab}</button>)}
      <button aria-label="Close home" onClick={close}>×</button>
    </header>
    <section key={page}>
      {page==='Home'?<>
        <div className="home-lead">
          <small>GRAFT / STUDIO</small>
          <h2>What would you like to make?</h2>
          <button className="home-primary" onClick={close}>Return to {project} →</button>
        </div>
        <div className="home-actions">{(Object.keys(homeActions) as HomeAction[]).map(id=>
          <button key={id} onClick={()=>run(()=>action(id))}><Icon d={ICONS[homeActions[id].icon]} size={18}/>{homeActions[id].label}</button>)}
          <button onClick={()=>visit('Workspace')}><Icon d={ICONS.theme} size={18}/>{current??'Choose workspace'}</button>
        </div>
        {resume&&<button className="home-row" onClick={()=>run(()=>action('lessons'))}>
          <strong>Resume · {resume.title}</strong>
          <small>{language?.name} · {resume.count} of {resume.total} solved</small>
        </button>}
        <h3>Recent snapshots</h3>
        {recent.length?recent.map((item,i)=><button className="home-row" key={i} onClick={()=>run(item.onClick)}>
          <strong>{item.label}</strong><small>{item.detail}</small>
        </button>):<p>No snapshots yet. Try an example or open a folder to get started.</p>}
      </>:page==='Examples'?<>
        <h2>Learn by changing a program</h2>
        <p>Each example opens in a new practice file. Your existing files stay in the project.</p>
        <input type="search" aria-label="Search examples" placeholder="Search by topic or difficulty" value={filter} onChange={e=>search(e.target.value)}/>
        {!matches.length&&<p>Try “loop”, “scores” or “beginner”.</p>}
        {matches.map(item=><article key={item.title}>
          <small>{item.level}</small><h3>{item.title}</h3><p>{item.goal}</p>
          <details><summary>Expected output</summary><code>{item.result}</code></details>
          <button onClick={()=>run(()=>example(item.index))}>Add example →</button>
        </article>)}
      </>:<>
        <h2>Choose your workspace</h2>
        <p>Pick a starting layout. Every tool stays available, and your files and theme stay the same.</p>
        {experiences.map(name=><button key={name} className="mode-choice" aria-pressed={mode===name} onClick={()=>preview(name)}>
          <span className="mode-thumbnail" data-mode={name} aria-hidden="true"><i/><i/></span>
          <span><strong>{name}</strong><small>{modes[name][0]}</small></span>
        </button>)}
        <p aria-live="polite">{modes[mode][1]}</p>
        <div className="home-options">
          <button className="home-primary" onClick={()=>run(()=>apply(mode))}>Use {mode}</button>
          {current&&<button onClick={()=>run(()=>apply())}>Restore original layout</button>}
          <button onClick={close}>Keep current layout</button>
        </div>
      </>}
    </section>
  </dialog>;
}
