// Resolve the saved palette before the first paint in either Tauri window.
try {
  const p=JSON.parse(localStorage.getItem('graft-appearance-v1')||'null');
  const choice=localStorage.getItem('theme')||'light-plus';
  const id=choice==='system'?(matchMedia('(prefers-color-scheme:dark)').matches?'dark-plus':'light-plus'):choice;
  document.documentElement.dataset.theme=id;
  if(p?.reducedMotion===true)document.documentElement.dataset.motion='reduce';
} catch {}
