export interface ThemeDef { id: string; name: string; dark: boolean; swatch: [string, string] }
/** Palettes live in styles.css as [data-theme] blocks; add a theme by adding one block there and one row here. */
export const THEMES: ThemeDef[] = [
  { id: 'dark-plus', name: 'Dark', dark: true, swatch: ['#182320', '#A3D8C3'] },
  { id: 'light-plus', name: 'Light', dark: false, swatch: ['#FFFEFA', '#17594B'] },
  { id: 'midnight', name: 'Midnight', dark: true, swatch: ['#0d1117', '#58a6ff'] },
  { id: 'paper', name: 'Paper', dark: false, swatch: ['#fbf8f1', '#b5651d'] },
];
