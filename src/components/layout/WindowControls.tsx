import { useEffect, useState } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import './window-controls.css';

const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
export const isMac = /Macintosh|Mac OS X/.test(ua) && !/iPhone|iPad/.test(ua);
/** Desktop app only: browsers and phones keep their own window chrome. */
export const hasWindowControls = isTauri() && !/Android|iPhone|iPad/.test(ua)
  && !(isMac && navigator.maxTouchPoints > 1); // iPadOS reports itself as a Mac

const report = (error: unknown) => console.error('Window control failed', error);
const Glyph = ({ d }: { d: string }) => (
  <svg viewBox="0 0 10 10" width="10" height="10" fill="none" stroke="currentColor" aria-hidden="true"><path d={d} /></svg>
);

export function WindowControls() {
  const [maximized, setMaximized] = useState(false);
  useEffect(() => {
    const win = getCurrentWindow();
    let alive = true;
    const sync = () => void win.isMaximized().then(v => { if (alive) setMaximized(v); }, report);
    sync();
    const unlisten = win.onResized(sync);
    return () => { alive = false; void unlisten.then(off => off(), report); };
  }, []);

  const win = getCurrentWindow();
  const button = (kind: 'close' | 'minimize' | 'maximize', label: string, d: string, run: () => Promise<void>) => (
    <button type="button" className={`wc-${kind}`} aria-label={label} title={label} onClick={() => void run().catch(report)}>
      <Glyph d={d} />
    </button>
  );
  const close = button('close', 'Close', 'M1 1l8 8M9 1L1 9', () => win.close());
  const minimize = button('minimize', 'Minimize', 'M1 5h8', () => win.minimize());
  const maximize = button('maximize', maximized ? 'Restore' : 'Maximize',
    maximized ? 'M1 3h6v6H1zM3 3V1h6v6H7' : 'M1 1h8v8H1z', () => win.toggleMaximize());

  return (
    <div className={`window-controls ${isMac ? 'mac' : ''}`} role="group" aria-label="Window">
      {isMac ? <>{close}{minimize}{maximize}</> : <>{minimize}{maximize}{close}</>}
    </div>
  );
}
