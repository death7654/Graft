import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';
import { loadSyntax } from './languages/syntaxAssets';
const start = () => createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);
loadSyntax().catch((e) => console.error('Syntax checking is unavailable', e)).finally(start);
