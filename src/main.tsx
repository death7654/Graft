import {StudyPanel} from './components/layout/StudyPanel';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { restoreDraft, type Draft } from './services/drafts';
import App from './App';
import './styles.css';
import './studio.css';
import './workspace.css';
import './learn.css';
import './appearance.css';
import { loadSyntax } from './languages/syntaxAssets';
const start = (draft?: Draft) => createRoot(document.getElementById('root')!).render(<React.StrictMode><App draft={draft} /></React.StrictMode>);
import {isTauri} from '@tauri-apps/api/core';
const delay=Number(import.meta.env.VITE_MIN_LOADING_DURATION_MS??3200);
const hold=isTauri()||import.meta.env.MODE==='test'?0:Math.max(0,Math.min(10000,Number.isFinite(delay)?delay:3200)-performance.now());
if(/^#study-[a-f0-9-]{36}$/.test(location.hash)){
  createRoot(document.getElementById('root')!).render(<StudyPanel id={location.hash.slice(1)}/>);
}else void Promise.all([
  loadSyntax().catch(e => console.error('Syntax checking is unavailable', e)),
  restoreDraft().catch(() => undefined),
  new Promise<void>(resolve=>setTimeout(resolve,hold)),
]).then(([, draft]) => start(draft));
