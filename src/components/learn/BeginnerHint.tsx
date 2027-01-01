import {useState} from 'react';

import {explainIssue} from '../../services/diagnostics';
export const beginnerAdvice=explainIssue;

export function BeginnerHint({language,error,empty,help,practice,examples}:{
  language?:string;error:string;empty:boolean;help:()=>void;practice:()=>void;examples:()=>void
}){
  const [dismissed,hide]=useState<string>();
  const key=empty?'empty':error;
  if(dismissed===key)return null;
  return <section className="beginner-advice" aria-label="Learning tip">
    <div>
      <strong>{empty?'Start with one block':'A clue for your next step'}</strong>
      <p>{empty?'Try Print, connect a number and press Run.':beginnerAdvice(error,language)}</p>
    </div>
    {empty?<><button onClick={practice}>Try it</button><button onClick={examples}>Examples</button></>:
      <button onClick={help}>Find help</button>}
    <button aria-label="Dismiss learning tip" onClick={()=>hide(key)}>×</button>
  </section>;
}
