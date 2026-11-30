/** All desktop-only calls live here; every function has a browser fallback. */
const inTauri = () => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export async function saveText(filename: string, content: string): Promise<void> {
  if (inTauri()) {
    try { const { invoke } = await import('@tauri-apps/api/core'); await invoke('save_text', { filename, content }); return; }
    catch { /* command not registered yet: fall through to download */ }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type: 'text/plain' }));
  a.download = filename; a.click(); URL.revokeObjectURL(a.href);
}

export function openText(accept = '.json'): Promise<string | null> {
  return new Promise((resolve) => {
    const i = document.createElement('input'); i.type = 'file'; i.accept = accept;
    i.onchange = async () => resolve(i.files?.[0] ? await i.files[0].text() : null);
    i.click();
  });
}
