import type { CustomArg, CustomBlockDef } from '../../types';

// Identifiers are editable fields, expressions accept nested blocks.
export function idiom(id: string, open: string, tip: string, close?: string, topLevel = false): CustomBlockDef {
  const args: CustomArg[] = Array.from(open.matchAll(/\{(\w+)\}/g), ([, name]) =>
    name === 'value' ? { name, kind: 'input' } : { name, kind: 'name', default: name });
  if (close !== undefined) args.push({ name: 'body', kind: 'body' });
  return { id, category: 'idioms', nativeOnly: true, topLevel, args,
    shape: close === undefined ? 'statement' : 'container',
    message: open + (close === undefined ? '' : ' {body} ' + close),
    code: { open, close }, tooltip: tip + ' Use Native Run to execute this block.' };
}
