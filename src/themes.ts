export interface ThemeDef { id: string; name: string; dark: boolean; swatch: [string, string] }
/** Palettes live in styles.css as [data-theme] blocks; add a theme by adding one block there and one row here. */
export const THEMES: ThemeDef[] = [
  { id: 'dark-plus', name: 'Dark', dark: true, swatch: ['#191B21', '#ACA9FF'] },
  { id: 'light-plus', name: 'Light', dark: false, swatch: ['#ffffff', '#5653C9'] },
  { id: 'midnight', name: 'Midnight', dark: true, swatch: ['#0d1117', '#58a6ff'] },
  { id: 'paper', name: 'Paper', dark: false, swatch: ['#fbf8f1', '#b5651d'] },
];
