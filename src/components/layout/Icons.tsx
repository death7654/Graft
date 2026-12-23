export const ICONS = {
  exec: 'M12 8a4 4 0 014 4v3a4 4 0 01-8 0v-3a4 4 0 014-4z M9 5l2 3 M15 5l-2 3 M4 12h4 M16 12h4 M5 19l3-2 M19 19l-3-2',
  files: 'M6 3h8l4 4v14H6z M14 3v4h4 M9 12h6 M9 16h6',
  projects: 'M3 6h6l2 2h10v11H3z',
  udf: 'M9 4H7v6l-3 2 3 2v6h2 M15 4h2v6l3 2-3 2v6h-2',
  tasks: 'M5 4h14v16H5z M8 12l3 3 5-6',
  native: 'M4 5h16v14H4z M7 9l3 3-3 3 M13 15h4',
  mem: 'M5 5h14v14H5z M9 9h6v6H9z M9 2v3 M15 2v3 M9 19v3 M15 19v3',
  console: 'M3 5h18v14H3z M7 10l3 2-3 2 M12 15h5',
  lang: 'M8 4C6 4 5 5 5 7v2c0 1-1 2-2 3 1 1 2 2 2 3v2c0 2 1 3 3 3 M16 4c2 0 3 1 3 3v2c0 1 1 2 2 3-1 1-2 2-2 3v2c0 2-1 3-3 3',
  theme: 'M12 3a9 9 0 100 18 9 9 0 000-18z M12 3a9 9 0 010 18z',
  learn: 'M12 3a6 6 0 00-3 11v3h6v-3a6 6 0 00-3-11z M10 21h4',
  quality: 'M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z M9 12l2 2 4-4',
  bigo: 'M3 20h18 M3 20V4 M6 17c4 0 5-6 8-9 2-2 4-2 7-2',
  play: 'M7 4l13 8-13 8z', pause: 'M8 5v14 M16 5v14', step: 'M5 4l9 8-9 8z M18 4v16', stepBack: 'M19 4l-9 8 9 8z M6 4v16',
  reset: 'M4 12a8 8 0 102.5-5.8 M4 4v5h5',
  menu: 'M4 6h16 M4 12h16 M4 18h16', close: 'M6 6l12 12 M18 6L6 18', more: 'M5 12h.01 M12 12h.01 M19 12h.01',
  blocks: 'M4 4h10v6H4z M10 14h10v6H10z M7 10v4h3', code: 'M8 7l-5 5 5 5 M16 7l5 5-5 5 M14 4l-4 16',
  swap: 'M7 4L3 8l4 4 M3 8h14 M17 12l4 4-4 4 M21 16H7', file: 'M6 3h8l4 4v14H6z M14 3v4h4',
  open: 'M3 7h6l2 2h10v10H3z', download: 'M12 4v11 M7 11l5 5 5-5 M5 20h14', upload: 'M12 16V5 M7 9l5-5 5 5 M5 20h14',
  trashAll: 'M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13 M10 11l4 4 M14 11l-4 4',
  trash: 'M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13 M10 11v6 M14 11v6', undo: 'M9 14L4 9l5-5 M4 9h10a6 6 0 010 12h-3', redo: 'M15 14l5-5-5-5 M20 9H10a6 6 0 000 12h3',
  fit: 'M4 9V4h5 M20 9V4h-5 M4 15v5h5 M20 15v5h-5', zoomIn: 'M11 4a7 7 0 100 14 7 7 0 000-14z M21 21l-5-5 M11 8v6 M8 11h6',
  zoomOut: 'M11 4a7 7 0 100 14 7 7 0 000-14z M21 21l-5-5 M8 11h6', sparkle: 'M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z',
  copy: 'M8 8h12v12H8z M4 16V4h12', check: 'M5 12l5 5 9-10', warning: 'M12 3l10 18H2z M12 10v5 M12 18v.5',
  chevDown: 'M6 9l6 6 6-6', panel: 'M3 4h18v16H3z M9 4v16', plus: 'M12 5v14 M5 12h14', apply: 'M5 12h14 M13 6l6 6-6 6',
  tab: 'M4 12h13 M13 7l5 5-5 5 M20 5v14', broom: 'M4 20h6 M14 4l6 6-8 8-6-6z M10 8l6 6',
  flow: 'M4 12a8 8 0 0113.7-5.6 M18 3v4h-4 M20 12a8 8 0 01-13.7 5.6 M6 21v-4h4',
  vars: 'M4 8l8-4 8 4v8l-8 4-8-4z M4 8l8 4 8-4 M12 12v8', math: 'M12 5v14 M5 12h14 M5 5l4 4 M19 19l-4-4',
} as const;
export type IconName = keyof typeof ICONS;

export const Icon = ({ d, size = 20 }: { d: string; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false"><path d={d} /></svg>);
