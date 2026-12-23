import type { LanguageConfigJSON } from '../types';
import { validatePack } from './pack';

/** Every file in ./packs is a built-in language: drop a new .json in that folder and it shows up. */
const files = import.meta.glob('./packs/*.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const ORDER = ['python', 'c', 'cpp', 'javascript', 'lua', 'rust'];

export const BUILTIN: LanguageConfigJSON[] = Object.values(files)
  .map((raw) => { const r = validatePack(raw); if (!r.pack) console.error('Built-in language pack is invalid:', r.errors); return r.pack; })
  .filter((p): p is LanguageConfigJSON => !!p)
  .sort((a, b) => (ORDER.indexOf(a.id) + 1 || 99) - (ORDER.indexOf(b.id) + 1 || 99) || a.name.localeCompare(b.name));
