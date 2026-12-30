import type { Expr, LanguageConfigJSON } from '../types';
import { parseExpr } from './parser';
import { customRef } from './customInfo';

// Blockly call fields use one neutral syntax, independent of the selected language.
const neutral = { id: 'neutral', name: 'Neutral', version: '1', fileExtension: 'txt', indent: '  ',
  binary: '{a} {op} {b}', categories: [], templates: {} } satisfies LanguageConfigJSON;

export function argumentText(e: Expr): string {
  switch (e.k) {
    case 'num': return String(e.v);
    case 'str': return JSON.stringify(e.v);
    case 'var': return e.n;
    case 'bin': return '(' + argumentText(e.a) + ' ' + e.op + ' ' + argumentText(e.b) + ')';
    case 'not': return 'not (' + argumentText(e.a) + ')';
    case 'idx': return argumentText(e.a) + '[' + argumentText(e.b) + ']';
    case 'len': return 'len(' + argumentText(e.a) + ')';
    case 'call': return e.name + '(' + e.args.map(argumentText).join(', ') + ')';
    case 'custom': {
      if(e.block==='cpp.namespace_read')return e.fields.space+'::'+e.fields.field;
      const ref = customRef(e.block);
      const head = ref?.def.code.open.split('(')[0] ?? e.block;
      return head + '(' + Object.values(e.inputs).map(argumentText).join(', ') + ')';
    }
  }
}

export function parseFieldArgs(raw: string): Expr[] {
  if (!raw.trim()) return [];
  try {
    const outer = parseExpr('arguments(' + raw + ')', neutral);
    if (outer.k === 'call') return outer.args;
  } catch { /* retain unfinished text while editing */ }
  return [{ k: 'var', n: raw.trim() }];
}
