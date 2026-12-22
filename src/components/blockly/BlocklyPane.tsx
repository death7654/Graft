import { walkStmts } from '../../types/ast';
import { useCallback, useEffect, useRef, useState } from 'react';
import * as Blockly from 'blockly';
import type { CustomBlockDef, Expr, LanguageConfigJSON, Stmt } from '../../types';
import { ICONS, Icon, type IconName } from '../layout/Icons';
import { categoryColour, regByKey, regByType, registerPacks, slug, typeFor } from './customBlocks';

const stmt = { previousStatement: null, nextStatement: null };
Blockly.defineBlocksWithJsonArray([
  { type: 'set_var', message0: 'set %1 to %2', args0: [{ type: 'field_input', name: 'NAME', text: 'x' }, { type: 'input_value', name: 'VALUE' }], style: 'var_blocks', tooltip: 'Store a value in a variable.', ...stmt },
  { type: 'push', message0: 'add %2 to list %1', args0: [{ type: 'field_input', name: 'NAME', text: 'nums' }, { type: 'input_value', name: 'VALUE' }], style: 'var_blocks', tooltip: 'Append a value to the end of a list.', ...stmt },
  { type: 'print', message0: 'print %1', args0: [{ type: 'input_value', name: 'VALUE' }], style: 'io_blocks', tooltip: 'Show a value in the console.', ...stmt },
  { type: 'flow_repeat', message0: 'repeat %1 times %2', args0: [{ type: 'input_value', name: 'TIMES' }, { type: 'input_statement', name: 'DO' }], style: 'flow_blocks', tooltip: 'Run the blocks inside again and again.', ...stmt },
  { type: 'flow_if', message0: 'if %1 then %2', args0: [{ type: 'input_value', name: 'COND' }, { type: 'input_statement', name: 'DO' }], style: 'flow_blocks', tooltip: 'Run the blocks inside only when the condition is true.', ...stmt },
  { type: 'change_var', message0: 'change %1 by %2', args0: [{ type: 'field_input', name: 'NAME', text: 'x' }, { type: 'input_value', name: 'VALUE' }], style: 'var_blocks', tooltip: 'Add a value to a variable (use a negative number to subtract).', ...stmt },
  { type: 'flow_while', message0: 'while %1 %2', args0: [{ type: 'input_value', name: 'COND' }, { type: 'input_statement', name: 'DO' }], style: 'flow_blocks', tooltip: 'Keep running the blocks inside while the condition is true.', ...stmt },
  { type: 'flow_ifelse', message0: 'if %1 then %2 else %3', args0: [{ type: 'input_value', name: 'COND' }, { type: 'input_statement', name: 'DO' }, { type: 'input_statement', name: 'ELSE' }], style: 'flow_blocks', tooltip: 'Run the first blocks if the condition is true, otherwise run the else blocks.', ...stmt },
  { type: 'flow_break', message0: 'break', args0: [], previousStatement: null, style: 'flow_blocks', tooltip: 'Leave the loop right away.' },
  { type: 'flow_continue', message0: 'continue', args0: [], previousStatement: null, style: 'flow_blocks', tooltip: 'Skip the rest of this round and start the next one.' },
  { type: 'flow_for', message0: 'for %1 from %2 to %3 %4', args0: [{ type: 'field_input', name: 'NAME', text: 'i' }, { type: 'input_value', name: 'FROM' }, { type: 'input_value', name: 'TO' }, { type: 'input_statement', name: 'DO' }], style: 'flow_blocks', tooltip: 'Count a variable up from the first number to just below the second.', ...stmt },
  { type: 'str', message0: '“%1”', args0: [{ type: 'field_input', name: 'TEXT', text: 'hello' }], output: 'String', style: 'math_blocks', tooltip: 'A piece of text.' },
  { type: 'not', message0: 'not %1', args0: [{ type: 'input_value', name: 'A' }], output: null, style: 'math_blocks', tooltip: 'Flips true to false and false to true.' },
  { type: 'len', message0: 'length of %1', args0: [{ type: 'input_value', name: 'A' }], output: 'Number', style: 'math_blocks', tooltip: 'How many items are in a list, or letters in a text.' },
  { type: 'idx', message0: 'item %2 of %1', inputsInline: true, args0: [{ type: 'input_value', name: 'A' }, { type: 'input_value', name: 'B' }], output: null, style: 'math_blocks', tooltip: 'The item at a position in a list. The first item is 0.' },
  { type: 'num', message0: '%1', args0: [{ type: 'field_number', name: 'V', value: 0 }], output: 'Number', style: 'math_blocks', tooltip: 'A number.' },
  { type: 'var_get', message0: '%1', args0: [{ type: 'field_input', name: 'N', text: 'x' }], output: null, style: 'var_blocks', tooltip: 'The value of a variable.' },
  { type: 'binop', message0: '%1 %2 %3', inputsInline: true, output: null, style: 'math_blocks', tooltip: 'Do maths or compare two values.',
    args0: [{ type: 'input_value', name: 'A' }, { type: 'field_dropdown', name: 'OP', options: ['+', '-', '*', '/', '%', '<', '>', '<=', '>=', '==', '!=', 'and', 'or'].map((o) => [o, o]) }, { type: 'input_value', name: 'B' }] },
  { type: 'function_def', message0: 'define function %1 parameters %2 %3', args0: [{ type: 'field_input', name: 'NAME', text: 'greet' }, { type: 'field_input', name: 'PARAMS', text: '' }, { type: 'input_statement', name: 'DO' }], style: 'flow_blocks', tooltip: 'Define a reusable function. Separate parameter names with commas.' },
  { type: 'function_call', message0: 'call function %1 with arguments %2', args0: [{ type: 'field_input', name: 'NAME', text: 'greet' }, { type: 'field_input', name: 'ARGS', text: '' }], style: 'flow_blocks', tooltip: 'Call a function. Enter comma-separated arguments.', ...stmt },
  { type: 'function_call_value', message0: 'result of %1 with arguments %2', args0: [{ type: 'field_input', name: 'NAME', text: 'add' }, { type: 'field_input', name: 'ARGS', text: '' }], output: null, style: 'math_blocks', tooltip: 'Call a function that returns a value.' },
  { type: 'function_return', message0: 'return %1', args0: [{ type: 'input_value', name: 'VALUE' }], style: 'flow_blocks', tooltip: 'Return a value from the current function.', ...stmt },
]);

const customParts = (b: Blockly.Block, def: CustomBlockDef) => {
  const fields: Record<string, string> = {}; const inputs: Record<string, Expr> = {};
  for (const a of def.args ?? []) { if (a.kind === 'input') inputs[a.name] = ex(b.getInputTargetBlock(a.name)); else if (a.kind !== 'body') fields[a.name] = String(b.getFieldValue(a.name) ?? ''); }
  return { fields, inputs };
};
const parseFieldArgs = (raw0: string): Expr[] => {
  const raw = raw0.trim(); if (!raw) return [];
  return raw.split(',').map((part) => { const v = part.trim(); const n = Number(v); if (/^-?\d+(\.\d+)?$/.test(v)) return { k: 'num', v: n }; if (/^['"].*['"]$/.test(v)) return { k: 'str', v: v.slice(1, -1) }; return { k: 'var', n: v }; });
};
const ex = (b: Blockly.Block | null): Expr => {
  if (!b) return { k: 'num', v: 0 };
  if (b.type === 'num') return { k: 'num', v: Number(b.getFieldValue('V')) };
  if (b.type === 'var_get') return { k: 'var', n: String(b.getFieldValue('N')) };
  if (b.type === 'str') return { k: 'str', v: String(b.getFieldValue('TEXT')) };
  if (b.type === 'function_call_value') return { k: 'call', name: String(b.getFieldValue('NAME') || 'function'), args: parseFieldArgs(String(b.getFieldValue('ARGS') ?? '')) };
  const cr = regByType(b.type);
  if (cr) return { k: 'custom', block: cr.key, ...customParts(b, cr.def) };
  if (b.type === 'not') return { k: 'not', a: ex(b.getInputTargetBlock('A')) };
  if (b.type === 'len') return { k: 'len', a: ex(b.getInputTargetBlock('A')) };
  if (b.type === 'idx') return { k: 'idx', a: ex(b.getInputTargetBlock('A')), b: ex(b.getInputTargetBlock('B')) };
  return { k: 'bin', op: String(b.getFieldValue('OP')), a: ex(b.getInputTargetBlock('A')), b: ex(b.getInputTargetBlock('B')) };
};
const stmts = (first: Blockly.Block | null): Stmt[] => {
  const out: Stmt[] = [];
  for (let c = first; c; c = c.getNextBlock()) {
    if (!c.isEnabled()) continue; // "Disable block" in the context menu skips it
    const id = c.id; const v = () => ex(c.getInputTargetBlock('VALUE')); const name = String(c.getFieldValue('NAME'));
    const body = () => stmts(c.getInputTargetBlock('DO'));
    switch (c.type) {
      case 'set_var': out.push({ id, kind: 'set', name, value: v() }); break;
      case 'push': out.push({ id, kind: 'push', name, value: v() }); break;
      case 'print': out.push({ id, kind: 'print', value: v() }); break;
      case 'flow_repeat': out.push({ id, kind: 'repeat', times: ex(c.getInputTargetBlock('TIMES')), body: body() }); break;
      case 'flow_if': out.push({ id, kind: 'if', cond: ex(c.getInputTargetBlock('COND')), body: body() }); break;
      case 'flow_ifelse': out.push({ id, kind: 'if', cond: ex(c.getInputTargetBlock('COND')), body: body(), orelse: stmts(c.getInputTargetBlock('ELSE')) }); break;
      case 'flow_while': out.push({ id, kind: 'while', cond: ex(c.getInputTargetBlock('COND')), body: body() }); break;
      case 'flow_for': out.push({ id, kind: 'for', name: String(c.getFieldValue('NAME')), from: ex(c.getInputTargetBlock('FROM')), to: ex(c.getInputTargetBlock('TO')), body: body() }); break;
      case 'change_var': out.push({ id, kind: 'change', name, value: v() }); break;
      case 'flow_break': out.push({ id, kind: 'break' }); break;
      case 'flow_continue': out.push({ id, kind: 'continue' }); break;
      case 'function_def': { const raw = String(c.getFieldValue('PARAMS') ?? ''); const params = raw.split(',').map((x) => x.trim()).filter(Boolean); out.push({ id, kind: 'function', name: String(c.getFieldValue('NAME') || 'function'), params, body: body() }); break; }
      case 'function_call': { const args = parseFieldArgs(String(c.getFieldValue('ARGS') ?? '')); out.push({ id, kind: 'invoke', name: String(c.getFieldValue('NAME') || 'function'), args }); break; }
      case 'function_return': out.push({ id, kind: 'return', value: c.getInputTargetBlock('VALUE') ? v() : undefined }); break;
      default: {
        const r = regByType(c.type); if (!r) break;
        const bodies: Record<string, Stmt[]> = {}; for (const a of r.def.args ?? []) if (a.kind === 'body') bodies[a.name] = stmts(c.getInputTargetBlock(a.name));
        out.push({ id, kind: 'custom', block: r.key, ...customParts(c, r.def), bodies });
      }
    }
  }
  return out;
};
const toProgram = (w: Blockly.Workspace): Stmt[] => w.getTopBlocks(true).flatMap((b) => stmts(b))
  .sort((a, b) => Number(b.kind === 'function') - Number(a.kind === 'function')); // definitions first

/** The main stack on the left, each function as a separate stack beside it. */
const layout = (prog: Stmt[]) => {
  const fns: Extract<Stmt, { kind: 'function' }>[] = [];
  walkStmts(prog, (s) => { if (s.kind === 'function') fns.push(s); });
  const main = chainS(prog);
  let y = 56;
  const blocks = fns.map((f) => {
    const body = chainS(f.body);
    const block = { type: 'function_def', x: main ? 460 : 32, y, fields: { NAME: f.name, PARAMS: f.params.join(', ') }, inputs: body ? { DO: body } : {} };
    y += 140 + f.body.length * 50;
    return block;
  });
  return { blocks: { languageVersion: 0, blocks: [...(main ? [{ ...main.block, x: 32, y: 56 }] : []), ...blocks] } };
};

/** Workspaces saved before definitions were separate have them inside stacks; pull them out. */
const detach = (saved: object): object => {
  const copy = JSON.parse(JSON.stringify(saved)); const out: any[] = [];
  const clean = (b: any): any => {
    if (!b) return b;
    for (const i of Object.values<any>(b.inputs ?? {})) if (i.block) { const c = clean(i.block); if (c) i.block = c; else delete i.block; }
    const next = b.next ? clean(b.next.block) : undefined;
    if (next) b.next = { block: next }; else delete b.next;
    if (b.type !== 'function_def') return b;
    delete b.next; out.push({ ...b, x: 460, y: 56 + out.length * 200 }); return next;
  };
  const tops = (copy.blocks?.blocks ?? []).map((b: any) => { const { x, y } = b; const c = clean(b); return c && { ...c, x, y }; }).filter(Boolean);
  if (copy.blocks) copy.blocks.blocks = [...tops, ...out];
  return copy;
};

type B = { block: Record<string, unknown> };
const eS = (e: Expr): B => {
  switch (e.k) {
    case 'num': return { block: { type: 'num', fields: { V: e.v } } };
    case 'str': return { block: { type: 'str', fields: { TEXT: e.v } } };
    case 'var': return { block: { type: 'var_get', fields: { N: e.n } } };
    case 'not': return { block: { type: 'not', inputs: { A: eS(e.a) } } };
    case 'len': return { block: { type: 'len', inputs: { A: eS(e.a) } } };
    case 'idx': return { block: { type: 'idx', inputs: { A: eS(e.a), B: eS(e.b) } } };
    case 'bin': return { block: { type: 'binop', fields: { OP: e.op }, inputs: { A: eS(e.a), B: eS(e.b) } } };
    case 'call': return { block: { type: 'function_call_value', fields: { NAME: e.name, ARGS: e.args.map((a) => a.k === 'num' ? String(a.v) : a.k === 'str' ? JSON.stringify(a.v) : a.k === 'var' ? a.n : '0').join(', ') } } };
    case 'custom': {
      const r = regByKey(e.block); if (!r) return { block: { type: 'num', fields: { V: 0 } } };
      return { block: { type: r.type, ...customS(r.def, e.fields, e.inputs) } };
    }
  }
};
const customS = (def: CustomBlockDef, fields: Record<string, string>, inputs: Record<string, Expr>, bodies: Record<string, Stmt[]> = {}) => {
  const f: Record<string, unknown> = {}; const i: Record<string, unknown> = {};
  for (const a of def.args ?? []) {
    if (a.kind === 'input') { if (inputs[a.name]) i[a.name] = eS(inputs[a.name]); }
    else if (a.kind === 'body') { const c = chainS(bodies[a.name] ?? []); if (c) i[a.name] = c; }
    else if (a.name in fields) f[a.name] = a.kind === 'number' ? Number(fields[a.name]) : fields[a.name];
  }
  return { fields: f, inputs: i };
};
const TYPES = { set: 'set_var', change: 'change_var', push: 'push', print: 'print', repeat: 'flow_repeat', for: 'flow_for', while: 'flow_while', if: 'flow_if', break: 'flow_break', continue: 'flow_continue' } as const;
/** Program -> Blockly serialization, used when code edits are applied back to blocks. */
const chainS = (ss: Stmt[]): B | undefined => ss.reduceRight<B | undefined>((next, s) => {
  if (s.kind === 'function') return next; // definitions are their own stacks (see layout)
  if (s.kind === 'invoke') { const cb: Record<string, unknown> = { type: 'function_call', fields: { NAME: s.name, ARGS: s.args.map((a) => a.k === 'num' ? String(a.v) : a.k === 'str' ? JSON.stringify(a.v) : a.k === 'var' ? a.n : '0').join(', ') } }; if (next) cb.next = next; return { block: cb }; }
  if (s.kind === 'return') { const cb: Record<string, unknown> = { type: 'function_return', inputs: s.value ? { VALUE: eS(s.value) } : {} }; if (next) cb.next = next; return { block: cb }; }
  if (s.kind === 'custom') {
    const r = regByKey(s.block); if (!r) return next; // a block from a pack that is not loaded cannot be drawn
    const cb: Record<string, unknown> = { type: r.type, ...customS(r.def, s.fields, s.inputs, s.bodies) }; if (next) cb.next = next; return { block: cb };
  }
  const b: Record<string, unknown> = { type: TYPES[s.kind] };
  const body = (name: string, list: Stmt[]) => { const c = chainS(list); return c ? { [name]: c } : {}; };
  switch (s.kind) {
    case 'set': case 'push': case 'change': b.fields = { NAME: s.name }; b.inputs = { VALUE: eS(s.value) }; break;
    case 'print': b.inputs = { VALUE: eS(s.value) }; break;
    case 'repeat': b.inputs = { TIMES: eS(s.times), ...body('DO', s.body) }; break;
    case 'while': b.inputs = { COND: eS(s.cond), ...body('DO', s.body) }; break;
    case 'for': b.fields = { NAME: s.name }; b.inputs = { FROM: eS(s.from), TO: eS(s.to), ...body('DO', s.body) }; break;
    case 'break': case 'continue': break;
    case 'if': b.type = s.orelse?.length ? 'flow_ifelse' : 'flow_if'; b.inputs = { COND: eS(s.cond), ...body('DO', s.body), ...(s.orelse?.length ? body('ELSE', s.orelse) : {}) }; break;
  }
  if (next) b.next = next;
  return { block: b };
}, undefined);

/* ---- Toolbox: every block arrives pre-filled so it is complete the moment it is dragged out. ---- */
const sh = (type: string, fields: Record<string, unknown>, inputs?: Record<string, unknown>) => ({ shadow: { type, fields, ...(inputs ? { inputs } : {}) } });
const PRESETS: Record<string, Record<string, unknown>> = {
  set_var: { inputs: { VALUE: sh('num', { V: 0 }) } }, push: { inputs: { VALUE: sh('num', { V: 1 }) } }, print: { inputs: { VALUE: sh('num', { V: 0 }) } },
  flow_repeat: { inputs: { TIMES: sh('num', { V: 3 }) } },
  flow_if: { inputs: { COND: sh('binop', { OP: '<' }, { A: sh('var_get', { N: 'x' }), B: sh('num', { V: 10 }) }) } },
  binop: { inputs: { A: sh('num', { V: 1 }), B: sh('num', { V: 1 }) } },
  flow_ifelse: { inputs: { COND: sh('binop', { OP: '<' }, { A: sh('var_get', { N: 'x' }), B: sh('num', { V: 10 }) }) } },
  flow_while: { inputs: { COND: sh('binop', { OP: '<' }, { A: sh('var_get', { N: 'x' }), B: sh('num', { V: 10 }) }) } },
  flow_for: { inputs: { FROM: sh('num', { V: 0 }), TO: sh('num', { V: 5 }) } },
  change_var: { inputs: { VALUE: sh('num', { V: 1 }) } },
  not: { inputs: { A: sh('binop', { OP: '<' }, { A: sh('var_get', { N: 'x' }), B: sh('num', { V: 10 }) }) } },
  len: { inputs: { A: sh('var_get', { N: 'nums' }) } },
  idx: { inputs: { A: sh('var_get', { N: 'nums' }), B: sh('num', { V: 0 }) } },
};
const customItem = (l: LanguageConfigJSON, d: CustomBlockDef) => {
  const inputs: Record<string, unknown> = {};
  for (const a of d.args ?? []) if (a.kind === 'input') inputs[a.name] = typeof a.default === 'string' ? sh('str', { TEXT: a.default }) : sh('num', { V: Number(a.default ?? 0) || 0 });
  return { kind: 'block', type: typeFor(l.id, d.id), ...(Object.keys(inputs).length ? { inputs } : {}) };
};
const blockItem = (l: LanguageConfigJSON, id: string) => { const d = l.customBlocks?.find((x) => x.id === id); return d ? customItem(l, d) : { kind: 'block', type: id, ...(PRESETS[id] ?? {}) }; };
const CAT_ICON: Record<string, IconName> = { flow: 'flow', vars: 'vars', math: 'math', io: 'console' };

/** Names currently used in the workspace, so variables can be dragged out of the toolbox instead of retyped. */
const usedNames = (w: Blockly.Workspace) => {
  const s = new Set<string>();
  for (const b of w.getAllBlocks(false)) { if (['set_var', 'change_var', 'flow_for', 'push'].includes(b.type)) s.add(String(b.getFieldValue('NAME'))); if (b.type === 'var_get') s.add(String(b.getFieldValue('N'))); }
  return [...s].filter(Boolean).sort();
};
const varBlocks = (w: Blockly.Workspace, l: LanguageConfigJSON, ids: string[]) => {
  const names = usedNames(w); const out: unknown[] = [];
  for (const t of ids) {
    if (t === 'var_get') { if (!names.length) out.push(blockItem(l, t)); else for (const n of names) out.push({ kind: 'block', type: 'var_get', fields: { N: n } }); }
    else out.push(blockItem(l, t));
  }
  return out;
};
const toolbox = (l: LanguageConfigJSON) => ({ kind: 'categoryToolbox', contents: l.categories.map((c) => ({
  kind: 'category', name: c.name, colour: categoryColour(c), cssConfig: { container: `blocklyToolboxCategory cat-${slug(c.id)}`, label: 'blocklyTreeLabel blocklyToolboxCategoryLabel' },
  ...(c.blocks.includes('var_get') ? { custom: `LIST_${c.id}` } : { contents: [...c.blocks.map((b) => blockItem(l, b)), ...(c.id === 'flow' ? [{ kind: 'block', type: 'function_def' }, { kind: 'block', type: 'function_call' }, { kind: 'block', type: 'function_return' }, { kind: 'block', type: 'function_call_value' }] : [])] }) })) });
const registerLists = (w: Blockly.WorkspaceSvg, l: LanguageConfigJSON) => {
  for (const c of l.categories) if (c.blocks.includes('var_get')) w.registerToolboxCategoryCallback(`LIST_${c.id}`, (ws) => varBlocks(ws, l, c.blocks) as never);
};

const BS = (p: string, s: string, t: string) => ({ colourPrimary: p, colourSecondary: s, colourTertiary: t });
// Scratch-inspired palette: bright fills with a darker rim so stacked blocks read clearly.
const mkTheme = (dark: boolean) => Blockly.Theme.defineTheme(dark ? 'ide-dark' : 'ide-light', {
  name: dark ? 'ide-dark' : 'ide-light', base: Blockly.Themes.Classic,
  blockStyles: { flow_blocks: BS('#FFAB19', '#FFC04D', '#CF8B17'), var_blocks: BS('#FF8C1A', '#FFA64D', '#DB6E00'),
    math_blocks: BS('#59C059', '#7ED17E', '#389438'), io_blocks: BS('#9966FF', '#B38CFF', '#774DCB') },
  fontStyle: { family: 'Inter, system-ui, sans-serif', weight: '600', size: 11 },
  componentStyles: { workspaceBackgroundColour: 'transparent', toolboxBackgroundColour: dark ? '#252526' : '#f3f3f3', toolboxForegroundColour: dark ? '#cccccc' : '#3b3b3b',
    flyoutBackgroundColour: dark ? '#252526' : '#f3f3f3', flyoutForegroundColour: dark ? '#cccccc' : '#3b3b3b', flyoutOpacity: 0.97, scrollbarColour: dark ? '#79797966' : '#64646466' },
});

/** Category icons are painted with CSS masks so they inherit the toolbox text colour in every theme. Packs may add categories, so this is rebuilt per language. */
const injectIconCss = (cats: { id: string }[]) => {
  let st = document.getElementById('blockly-cat-icons') as HTMLStyleElement | null;
  if (!st) { st = document.createElement('style'); st.id = 'blockly-cat-icons'; document.head.appendChild(st); }
  st.textContent = cats.map(({ id }) => {
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'><path d='${ICONS[CAT_ICON[id] ?? 'code']}'/></svg>`;
    const url = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
    return `.cat-${slug(id)} .blocklyToolboxCategoryLabel::before{content:'';display:inline-block;width:16px;height:16px;margin-right:6px;vertical-align:-3px;background:currentColor;-webkit-mask:${url} center/contain no-repeat;mask:${url} center/contain no-repeat}`;
  }).join('\n');
};

const n = (v: number) => ({ block: { type: 'num', fields: { V: v } } });
const sample = () => ({ blocks: { languageVersion: 0, blocks: [{ x: 32, y: 56, type: 'set_var', fields: { NAME: 'total' }, inputs: { VALUE: n(0) }, next: { block: {
  type: 'flow_repeat', inputs: { TIMES: n(4), DO: { block: { type: 'set_var', fields: { NAME: 'total' }, inputs: { VALUE: { block: { type: 'binop', fields: { OP: '+' },
    inputs: { A: { block: { type: 'var_get', fields: { N: 'total' } } }, B: n(2) } } } }, next: { block: { type: 'push', fields: { NAME: 'nums' }, inputs: { VALUE: { block: { type: 'var_get', fields: { N: 'total' } } } } } } } } },
  next: { block: { type: 'flow_if', inputs: { COND: { block: { type: 'binop', fields: { OP: '>' }, inputs: { A: { block: { type: 'var_get', fields: { N: 'total' } } }, B: n(5) } } },
    DO: { block: { type: 'print', inputs: { VALUE: { block: { type: 'var_get', fields: { N: 'total' } } } } } } } } } } } }] } });

const KEY = 'blocks-workspace';
const readSaved = (): object | null => { try { const t = localStorage.getItem(KEY); return t ? JSON.parse(t) : null; } catch { return null; } };
const writeSaved = (s: object) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage unavailable */ } };
const isCompact = () => window.matchMedia('(max-width: 720px)').matches;

type Bin = { id: number; json: Blockly.serialization.blocks.State };
let binId = 0;
/** Renders the deleted blocks as real (read-only) blocks; tapping one restores it. */
function BinPreview({ items, dark, onPick }: { items: Bin[]; dark: boolean; onPick: (it: Bin) => void }) {
  const el = useRef<HTMLDivElement>(null); const pick = useRef(onPick); pick.current = onPick;
  const map = useRef(new Map<string, Bin>()); const wsr = useRef<Blockly.WorkspaceSvg | null>(null);
  const [h, setH] = useState(120);
  useEffect(() => {
    const w = Blockly.inject(el.current!, { readOnly: true, renderer: 'zelos', theme: mkTheme(dark), sounds: false, zoom: { startScale: 0.8, controls: false, wheel: false, pinch: false },
      move: { scrollbars: { horizontal: true, vertical: true }, drag: true, wheel: true } });
    wsr.current = w; map.current.clear(); let y = 8;
    for (const it of items) {
      try { const b = Blockly.serialization.blocks.append({ ...it.json, x: 8, y }, w) as Blockly.BlockSvg; map.current.set(b.id, it); y += b.getHeightWidth().height + 14; } catch { /* unknown block type */ }
    }
    setH(Math.max(70, Math.min(y * 0.8 + 12, 300)));
    return () => { w.dispose(); wsr.current = null; };
  }, [items, dark]);
  useEffect(() => { if (wsr.current) Blockly.svgResize(wsr.current); }, [h]);
  // Blockly swallows pointer events on its own SVG before React sees them, so listen natively in the capture phase.
  useEffect(() => {
    const host = el.current!; let d: { x: number; y: number; t: Element | null } | null = null;
    const find = (t: Element | null) => { const id = t?.closest('[data-id]')?.getAttribute('data-id'); const root = id ? wsr.current?.getBlockById(id)?.getRootBlock() : null; return root ? map.current.get(root.id) ?? null : null; };
    const down = (e: PointerEvent) => { d = { x: e.clientX, y: e.clientY, t: e.target as Element }; };
    const up = (e: PointerEvent) => {
      if (!d) return; const moved = Math.hypot(e.clientX - d.x, e.clientY - d.y) > 8; const it = find(d.t); d = null;
      if (!moved && it) pick.current(it); // a drag is a scroll, not a tap
    };
    const cancel = () => { d = null; };
    host.addEventListener('pointerdown', down, true); host.addEventListener('pointerup', up, true); host.addEventListener('pointercancel', cancel, true);
    return () => { host.removeEventListener('pointerdown', down, true); host.removeEventListener('pointerup', up, true); host.removeEventListener('pointercancel', cancel, true); };
  }, []);
  return <div ref={el} className="bk-bin-view" style={{ height: h }} title="Tap a block to restore it" />;
}

interface Props { lang: LanguageConfigJSON; packs: LanguageConfigJSON[]; dark: boolean; activeId?: string; load: { n: number; prog?: Stmt[] }; onProgram: (p: Stmt[]) => void }

export function BlocklyPane({ lang, packs, dark, activeId, load, onProgram }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const ws = useRef<Blockly.WorkspaceSvg | null>(null);
  const cb = useRef(onProgram); cb.current = onProgram;
  const langRef = useRef(lang); langRef.current = lang;
  const packsRef = useRef(packs); packsRef.current = packs;
  const darkRef = useRef(dark); darkRef.current = dark;
  const selected = useRef<string | null>(null);
  const [compact, setCompact] = useState(isCompact);
  const [confirmClear, setConfirmClear] = useState(false);
  const [bin, setBin] = useState<Bin[]>([]); const [binOpen, setBinOpen] = useState(false);

  useEffect(() => { const m = window.matchMedia('(max-width: 720px)'); const f = () => setCompact(m.matches); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, []);

  // (Re)build the workspace when the layout class changes so phones get touch-sized controls; content survives via serialization.
  useEffect(() => {
    registerPacks(packsRef.current); injectIconCss(langRef.current.categories);
    const prev = ws.current ? Blockly.serialization.workspaces.save(ws.current) : null;
    const w = Blockly.inject(host.current!, { toolbox: toolbox(langRef.current), renderer: 'zelos', theme: mkTheme(darkRef.current), sounds: false,
      grid: { spacing: 24, length: 2, colour: 'rgba(128,128,128,.18)', snap: true },
      zoom: { controls: false, wheel: !compact, pinch: true, startScale: compact ? 0.8 : 0.9, minScale: 0.3, maxScale: 2, scaleSpeed: 1.2 },
      move: { scrollbars: true, drag: true, wheel: !compact }, trashcan: false });
    ws.current = w; registerLists(w, langRef.current);
    Blockly.Events.disable();
    const raw = prev ?? readSaved(); const saved = raw ? detach(raw) : null;
    try { Blockly.serialization.workspaces.load(saved ?? sample(), w); }
    catch { // never overwrite work we could not read (e.g. it uses a language pack that is gone): keep a copy and start from the sample
      if (saved && !prev) { try { localStorage.setItem(`${KEY}-unreadable`, JSON.stringify(saved)); } catch { /* storage unavailable */ } }
      w.clear(); Blockly.serialization.workspaces.load(sample(), w);
    }
    Blockly.Events.enable();
    cb.current(toProgram(w));
    let raf = 0; let timer = 0;
    w.addChangeListener((e: Blockly.Events.Abstract) => {
      if (e.type === Blockly.Events.BLOCK_DELETE) {
        const d = e as Blockly.Events.BlockDelete;
        if (d.recordUndo !== false && d.oldJson && !(d.oldJson as { shadow?: unknown }).shadow) setBin((b) => [{ id: ++binId, json: d.oldJson as Blockly.serialization.blocks.State }, ...b].slice(0, 30));
      }
      const u = e as unknown as { isUiEvent?: boolean; isUi?: boolean };
      if (e.type === Blockly.Events.SELECTED) selected.current = (e as Blockly.Events.Selected).newElementId ?? null;
      if (u.isUiEvent ?? u.isUi) return;
      cancelAnimationFrame(raf); raf = requestAnimationFrame(() => cb.current(toProgram(w)));
      window.clearTimeout(timer); timer = window.setTimeout(() => writeSaved(Blockly.serialization.workspaces.save(w)), 400);
    });
    // Keeps Blockly sized through pane swaps, divider drags, tab switches and dock changes.
    const ro = new ResizeObserver(() => Blockly.svgResize(w)); ro.observe(host.current!);
    return () => { cancelAnimationFrame(raf); window.clearTimeout(timer); writeSaved(Blockly.serialization.workspaces.save(w)); ro.disconnect(); w.dispose(); if (ws.current === w) ws.current = null; };
  }, [compact]);

  useEffect(() => { const w = ws.current; if (!w) return; injectIconCss(lang.categories); registerLists(w, lang); w.updateToolbox(toolbox(lang) as never); }, [lang]);
  // Packs were added, removed or edited: re-register their blocks, then rebuild the workspace from the neutral program so every block matches its new definition.
  useEffect(() => {
    const w = ws.current; if (!w) return;
    const prog = toProgram(w); if (!registerPacks(packs)) return;
    Blockly.Events.disable();
    try { w.clear(); Blockly.serialization.workspaces.load(layout(prog), w); } finally { Blockly.Events.enable(); }
    registerLists(w, langRef.current); w.updateToolbox(toolbox(langRef.current) as never);
    cb.current(toProgram(w)); writeSaved(Blockly.serialization.workspaces.save(w));
  }, [packs]);
  useEffect(() => { ws.current?.setTheme(mkTheme(dark)); }, [dark]);
  useEffect(() => {
    const w = ws.current; if (!w) return;
    w.highlightBlock(activeId ?? null);
    const b = activeId ? w.getBlockById(activeId) : null; if (!b) return;
    try { // scroll only when the block has left the visible area, so playback does not jitter
      const v = w.getMetricsManager().getViewMetrics(true); const p = b.getRelativeToSurfaceXY(); const s = b.getHeightWidth();
      if (p.x < v.left || p.y < v.top || p.x + s.width > v.left + v.width || p.y + s.height > v.top + v.height) w.centerOnBlock(b.id, true);
    } catch { /* metrics unavailable while hidden */ }
  }, [activeId]);
  useEffect(() => {
    if (load.n < 1 || !ws.current) return;
        const w = ws.current; Blockly.Events.disable(); // replacing the whole program is not "throwing blocks away"
    try { w.clear(); Blockly.serialization.workspaces.load(load.prog ? layout(load.prog) : sample(), w); } finally { Blockly.Events.enable(); }
    cb.current(toProgram(w)); writeSaved(Blockly.serialization.workspaces.save(w)); setBin([]);
  }, [load.n]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (!confirmClear) return; const t = window.setTimeout(() => setConfirmClear(false), 3000); return () => window.clearTimeout(t); }, [confirmClear]);

  const zoom = useCallback((d: number) => { const w = ws.current; if (w) w.zoomCenter(d); }, []);
  const fit = useCallback(() => { const w = ws.current; if (!w) return; w.setScale(compact ? 0.8 : 0.9); w.scrollCenter(); }, [compact]);
  const del = () => { const b = selected.current ? ws.current?.getBlockById(selected.current) : null; if (b) { b.dispose(true); selected.current = null; } };
  const clear = () => { if (!confirmClear) { setConfirmClear(true); return; } const w = ws.current; if (w) {
      const tops = w.getTopBlocks(true).map((b) => Blockly.serialization.blocks.save(b)).filter((j): j is Blockly.serialization.blocks.State => !!j);
      Blockly.Events.disable(); try { w.clear(); } finally { Blockly.Events.enable(); }
      setBin((b) => [...tops.map((json) => ({ id: ++binId, json })).reverse(), ...b].slice(0, 30)); cb.current(toProgram(w)); writeSaved(Blockly.serialization.workspaces.save(w));
    }
    setConfirmClear(false); };
  const restore = (it: Bin) => {
    const w = ws.current; if (!w) return;
    const v = w.getMetricsManager().getViewMetrics(true); const j = { ...it.json, x: v.left + 40, y: v.top + 40 };
    try { (Blockly.serialization.blocks.append(j, w) as Blockly.BlockSvg).select(); } catch { /* block type no longer available */ }
    setBin((all) => all.filter((x) => x.id !== it.id)); if (bin.length <= 1) setBinOpen(false);
  };

  const Btn = ({ icon, label, onClick, cls = '' }: { icon: IconName; label: string; onClick: () => void; cls?: string }) =>
    <button className={cls} title={label} aria-label={label} onClick={onClick}><Icon d={ICONS[icon]} size={18} /></button>;

  return (
    <div className="blockly-wrap">
      <div ref={host} className="blockly-host" />
      <div className="bk-tools" role="toolbar" aria-label="Block editor tools">
        <Btn icon="undo" label="Undo" onClick={() => ws.current?.undo(false)} />
        <Btn icon="redo" label="Redo" onClick={() => ws.current?.undo(true)} />
        <i className="sep" />
        <Btn icon="zoomOut" label="Zoom out" onClick={() => zoom(-1)} />
        <Btn icon="zoomIn" label="Zoom in" onClick={() => zoom(1)} />
        <Btn icon="fit" label="Reset view" onClick={fit} />
        <Btn icon="broom" label="Tidy up blocks" onClick={() => ws.current?.cleanUp()} />
        <i className="sep" />
        <Btn icon="close" label="Delete selected block" onClick={del} />
        <button className={binOpen ? 'on' : ''} title="Deleted blocks" aria-label={`Deleted blocks (${bin.length})`} aria-expanded={binOpen} onClick={() => setBinOpen((o) => !o)}>
          <Icon d={ICONS.trash} size={18} />{bin.length > 0 && <b className="badge-n">{bin.length}</b>}</button>
        <button className={confirmClear ? 'danger' : ''} title="Clear all blocks" aria-label={confirmClear ? 'Tap again to clear all blocks' : 'Clear all blocks'} onClick={clear}>
          <Icon d={ICONS.trashAll} size={18} />{confirmClear && <span>Tap again</span>}</button>
      </div>
      {binOpen && <>
        <div className="bk-backdrop" onClick={() => setBinOpen(false)} />
        <div className="bk-bin" role="dialog" aria-label="Deleted blocks">
          <div className="bk-bin-head"><b>Deleted blocks</b><span className="spacer" />
            {bin.length > 0 && <button onClick={() => { setBin([]); setBinOpen(false); }}>Empty</button>}
            <button aria-label="Close" onClick={() => setBinOpen(false)}><Icon d={ICONS.close} size={14} /></button></div>
          {bin.length ? <><BinPreview items={bin} dark={dark} onPick={restore} /><div className="empty">Tap a block to put it back.</div></>
            : <div className="empty">Nothing here. Blocks you delete show up so you can bring them back.</div>}
        </div></>}
    </div>
  );
}
