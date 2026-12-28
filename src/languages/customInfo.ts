import type { CustomBlockDef, Expr, LanguageConfigJSON } from '../types';
import { customKey, indexCustom, type CustomRef } from './pack';
import type { CustomLookup } from '../engine/interpreter';

/** The custom blocks of every loaded pack. The app refreshes this whenever packs change; analysis and the simulator read it. */
let index = new Map<string, CustomRef>();
export const setCustomIndex = (packs: LanguageConfigJSON[]) => { index = indexCustom(packs); };
export const customRef = (key: string): CustomRef | undefined => index.get(key);
export { customKey };

const PLAIN = (m: string) => m.replace(/\{(\w+)\}/g, (_, k: string) => k);
/** "read a whole number into {name}" with the block's actual values filled in. */
export function customText(key: string, fields: Record<string, string>, inputs: Record<string, Expr>, show: (e: Expr) => string): string {
  const d = customRef(key)?.def; if (!d) return key.split('.').slice(1).join('.') || key;
  return d.message.replace(/\{(\w+)\}/g, (_, k: string) => (k in fields ? fields[k] : k in inputs ? show(inputs[k]) : k));
}

export const simLookup: CustomLookup = (key) => {
  const d: CustomBlockDef | undefined = customRef(key)?.def; if (!d) return undefined;
  const firstField = d.args?.find((a) => a.kind !== 'input' && a.kind !== 'body' && a.kind !== 'name');
  return { nativeOnly: d.nativeOnly || d.dynamic, label: PLAIN(d.message).replace(/\s+/g, ' ').split(' ').slice(0, 3).join(' '), sim: d.import ? 'declaration' : d.sim, defines: d.defines, valueType: d.valueType, printArg: d.sim === 'print' ? firstField?.name : undefined };
};
