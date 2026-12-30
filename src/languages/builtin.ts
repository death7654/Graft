import {repeatedArray} from './repeatedArray';
import {nestedArray} from './nestedArray';
import type { LanguageConfigJSON } from '../types';
import { validatePack } from './pack';

/** Every file in ./packs is a built-in language: drop a new .json in that folder and it shows up. */
const files = import.meta.glob('./packs/*.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const modules = import.meta.glob('./modules/*/pack.ts', { eager: true, import: 'default' });
const ORDER = ['python', 'c', 'cpp', 'javascript', 'lua', 'rust'];

const extras = import.meta.glob('./modules/*/blocks.ts', { eager: true, import: 'default' }) as Record<string, NonNullable<LanguageConfigJSON['customBlocks']>>;
const guides = import.meta.glob('./modules/*/lessons.ts', { eager: true, import: 'default' }) as
  Record<string, Record<string, NonNullable<LanguageConfigJSON['customBlocks']>[number]['lesson']>>;
function extend(raw: unknown) {
  const pack = raw as LanguageConfigJSON;
  const additions = extras['./modules/' + pack.id + '/blocks.ts'];
  const lessons = guides['./modules/' + pack.id + '/lessons.ts'] ?? {};
  const customBlocks = [...(pack.customBlocks ?? []), ...(additions ?? [])].map(block =>
    Object.prototype.hasOwnProperty.call(lessons, block.id) ? {...block, lesson: lessons[block.id]} : block);
  const repeat=repeatedArray(pack.id);
  const nested=nestedArray(pack.id);
  const categories=pack.categories.map(c=>({...c,blocks:[...c.blocks]}));
  for(const constructor of [repeat,nested]){
    if(!constructor)continue;
    customBlocks.push(constructor);
    const arrays=categories.find(c=>c.id==='arrays');
    if(arrays)arrays.blocks.push(constructor.id);
    else categories.push({id:'arrays',name:'Arrays',colour:260,blocks:[constructor.id]});
  }
  if(additions)categories.push({id:'idioms',name:pack.name,colour:235,blocks:additions.map(b=>b.id)});
  return {...pack,customBlocks,categories};
}

const validated = [...Object.values(files), ...Object.values(modules)]
  .map((raw) => { const r = validatePack(extend(raw)); if (!r.pack) console.error('Built-in language pack is invalid:', r.errors); return r.pack; })
  .filter((p): p is LanguageConfigJSON => !!p)
  .sort((a, b) => (ORDER.indexOf(a.id) + 1 || 99) - (ORDER.indexOf(b.id) + 1 || 99) || a.name.localeCompare(b.name));

import {blockRegistry} from './contracts';
export {blockRegistry};
const registry = new Map<string, LanguageConfigJSON>();
for (const pack of validated) {
  if (registry.has(pack.id)) throw new Error('Duplicate built-in language id ' + pack.id);
  const contract=blockRegistry.get(pack.id);
  if(contract&&contract.grammar!==pack.syntax?.grammar)throw Error('Mismatched grammar for '+pack.id);
  registry.set(pack.id, pack);
}
export const BUILTIN = [...registry.values()];
