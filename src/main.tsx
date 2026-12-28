import React from 'react';
import { createRoot } from 'react-dom/client';
import { restoreDraft, type Draft } from './services/drafts';
import App from './App';
import './styles.css';
import './studio.css';
import './workspace.css';
import './learn.css';
import { loadSyntax } from './languages/syntaxAssets';
const start = (draft?: Draft) => createRoot(document.getElementById('root')!).render(<React.StrictMode><App draft={draft} /></React.StrictMode>);
void Promise.all([
  loadSyntax().catch(e => console.error('Syntax checking is unavailable', e)),
  restoreDraft().catch(() => undefined),
]).then(([, draft]) => start(draft));
