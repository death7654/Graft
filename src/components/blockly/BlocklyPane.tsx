import { useEffect, useRef } from 'react';
import * as Blockly from 'blockly';
import type { Expr, LanguageConfigJSON, Stmt } from '../../types';

const stmt = { previousStatement: null, nextStatement: null };
Blockly.defineBlocksWithJsonArray([
  { type: 'set_var', message0: 'set %1 to %2', args0: [{ type: 'field_input', name: 'NAME', text: 'x' }, { type: 'input_value', name: 'VALUE' }], style: 'var_blocks', ...stmt },
  { type: 'push', message0: 'add %2 to list %1', args0: [{ type: 'field_input', name: 'NAME', text: 'nums' }, { type: 'input_value', name: 'VALUE' }], style: 'var_blocks', ...stmt },
  { type: 'print', message0: 'print %1', args0: [{ type: 'input_value', name: 'VALUE' }], style: 'io_blocks', ...stmt },
  { type: 'flow_repeat', message0: 'repeat %1 times %2', args0: [{ type: 'input_value', name: 'TIMES' }, { type: 'input_statement', name: 'DO' }], style: 'flow_blocks', ...stmt },
  { type: 'flow_if', message0: 'if %1 then %2', args0: [{ type: 'input_value', name: 'COND' }, { type: 'input_statement', name: 'DO' }], style: 'flow_blocks', ...stmt },
  { type: 'num', message0: '%1', args0: [{ type: 'field_number', name: 'V', value: 0 }], output: 'Number', style: 'math_blocks' },
  { type: 'var_get', message0: '%1', args0: [{ type: 'field_input', name: 'N', text: 'x' }], output: null, style: 'var_blocks' },
  { type: 'binop', message0: '%1 %2 %3', inputsInline: true, output: null, style: 'math_blocks',
    args0: [{ type: 'input_value', name: 'A' }, { type: 'field_dropdown', name: 'OP', options: ['+', '-', '*', '/', '%', '<', '>', '=='].map((o) => [o, o]) }, { type: 'input_value', name: 'B' }] },
]);

const ex = (b: Blockly.Block | null): Expr => {
  if (!b) return { k: 'num', v: 0 };
  if (b.type === 'num') return { k: 'num', v: Number(b.getFieldValue('V')) };
  if (b.type === 'var_get') return { k: 'var', n: String(b.getFieldValue('N')) };
  return { k: 'bin', op: String(b.getFieldValue('OP')), a: ex(b.getInputTargetBlock('A')), b: ex(b.getInputTargetBlock('B')) };
};
const stmts = (first: Blockly.Block | null): Stmt[] => {
  const out: Stmt[] = [];
  for (let c = first; c; c = c.getNextBlock()) {
    const id = c.id; const v = () => ex(c.getInputTargetBlock('VALUE')); const name = String(c.getFieldValue('NAME'));
    const body = () => stmts(c.getInputTargetBlock('DO'));
    switch (c.type) {
      case 'set_var': out.push({ id, kind: 'set', name, value: v() }); break;
      case 'push': out.push({ id, kind: 'push', name, value: v() }); break;
      case 'print': out.push({ id, kind: 'print', value: v() }); break;
      case 'flow_repeat': out.push({ id, kind: 'repeat', times: ex(c.getInputTargetBlock('TIMES')), body: body() }); break;
      case 'flow_if': out.push({ id, kind: 'if', cond: ex(c.getInputTargetBlock('COND')), body: body() }); break;
    }
  }
  return out;
};
const toProgram = (w: Blockly.Workspace): Stmt[] => w.getTopBlocks(true).flatMap((b) => stmts(b));

type B = { block: Record<string, unknown> };
const eS = (e: Expr): B => e.k === 'num' ? { block: { type: 'num', fields: { V: e.v } } } : e.k === 'var' ? { block: { type: 'var_get', fields: { N: e.n } } }
  : { block: { type: 'binop', fields: { OP: e.op }, inputs: { A: eS(e.a), B: eS(e.b) } } };
/** Program -> Blockly serialization, used when code edits are applied back to blocks. */
const chainS = (ss: Stmt[]): B | undefined => ss.reduceRight<B | undefined>((next, s) => {
  const b: Record<string, unknown> = { type: s.kind === 'set' ? 'set_var' : s.kind === 'repeat' ? 'flow_repeat' : s.kind === 'if' ? 'flow_if' : s.kind };
  if (s.kind === 'set' || s.kind === 'push') { b.fields = { NAME: s.name }; b.inputs = { VALUE: eS(s.value) }; }
  else if (s.kind === 'print') b.inputs = { VALUE: eS(s.value) };
  else { const body = chainS(s.body); b.inputs = { ...(s.kind === 'repeat' ? { TIMES: eS(s.times) } : { COND: eS(s.cond) }), ...(body ? { DO: body } : {}) }; }
  if (next) b.next = next;
  return { block: b };
}, undefined);

const toolbox = (l: LanguageConfigJSON) => ({ kind: 'categoryToolbox', contents: l.categories.map((c) => ({
  kind: 'category', name: c.name, colour: CAT[c.id] ?? String(c.colour), contents: c.blocks.map((type) => ({ kind: 'block', type })) })) });

const BS = (p: string, s: string, t: string) => ({ colourPrimary: p, colourSecondary: s, colourTertiary: t });
const CAT: Record<string, string> = { flow: '#FFAB19', vars: '#FF8C1A', math: '#59C059', io: '#9966FF' };
// Scratch-inspired palette: bright fills with a darker rim so stacked blocks read clearly.
const mkTheme = (dark: boolean) => Blockly.Theme.defineTheme(dark ? 'ide-dark' : 'ide-light', {
  name: dark ? 'ide-dark' : 'ide-light', base: Blockly.Themes.Classic,
  blockStyles: { flow_blocks: BS('#FFAB19', '#FFC04D', '#CF8B17'), var_blocks: BS('#FF8C1A', '#FFA64D', '#DB6E00'),
    math_blocks: BS('#59C059', '#7ED17E', '#389438'), io_blocks: BS('#9966FF', '#B38CFF', '#774DCB') },
  fontStyle: { family: 'Inter, system-ui, sans-serif', weight: '600', size: 11 },
  componentStyles: { workspaceBackgroundColour: 'transparent', toolboxBackgroundColour: 'transparent', toolboxForegroundColour: dark ? '#cccccc' : '#3b3b3b',
    flyoutBackgroundColour: dark ? '#252526' : '#f3f3f3', flyoutForegroundColour: dark ? '#cccccc' : '#3b3b3b', flyoutOpacity: 0.97, scrollbarColour: dark ? '#79797966' : '#64646466' },
});

const n = (v: number) => ({ block: { type: 'num', fields: { V: v } } });
const sample = () => ({ blocks: { languageVersion: 0, blocks: [{ type: 'set_var', fields: { NAME: 'total' }, inputs: { VALUE: n(0) }, next: { block: {
  type: 'flow_repeat', inputs: { TIMES: n(4), DO: { block: { type: 'set_var', fields: { NAME: 'total' }, inputs: { VALUE: { block: { type: 'binop', fields: { OP: '+' },
    inputs: { A: { block: { type: 'var_get', fields: { N: 'total' } } }, B: n(2) } } } }, next: { block: { type: 'push', fields: { NAME: 'nums' }, inputs: { VALUE: { block: { type: 'var_get', fields: { N: 'total' } } } } } } } } },
  next: { block: { type: 'flow_if', inputs: { COND: { block: { type: 'binop', fields: { OP: '>' }, inputs: { A: { block: { type: 'var_get', fields: { N: 'total' } } }, B: n(5) } } },
    DO: { block: { type: 'print', inputs: { VALUE: { block: { type: 'var_get', fields: { N: 'total' } } } } } } } } } } } }] } });

interface Props { lang: LanguageConfigJSON; dark: boolean; activeId?: string; load: { n: number; prog?: Stmt[] }; onProgram: (p: Stmt[]) => void }

export function BlocklyPane({ lang, dark, activeId, load, onProgram }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const ws = useRef<Blockly.WorkspaceSvg | null>(null);
  const cb = useRef(onProgram); cb.current = onProgram;

  useEffect(() => {
    const w = Blockly.inject(host.current!, { toolbox: toolbox(lang), renderer: 'zelos', theme: mkTheme(dark),
      grid: { spacing: 24, length: 2, colour: 'rgba(128,128,128,.18)', snap: true }, zoom: { controls: true, wheel: true, startScale: 0.9 }, trashcan: true });
    ws.current = w;
    Blockly.serialization.workspaces.load(sample(), w);
    cb.current(toProgram(w));
    w.addChangeListener((e: Blockly.Events.Abstract) => { if (!e.isUi) cb.current(toProgram(w)); });
    // Keeps Blockly sized through pane swaps, divider drags and dock changes.
    const ro = new ResizeObserver(() => Blockly.svgResize(w)); ro.observe(host.current!);
    return () => { ro.disconnect(); w.dispose(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { ws.current?.updateToolbox(toolbox(lang)); }, [lang]);
  useEffect(() => { ws.current?.setTheme(mkTheme(dark)); }, [dark]);
  useEffect(() => { ws.current?.highlightBlock(activeId ?? null); }, [activeId]);
  useEffect(() => {
    if (load.n < 1 || !ws.current) return;
    const top = load.prog ? chainS(load.prog) : undefined;
    ws.current.clear();
    Blockly.serialization.workspaces.load(load.prog ? { blocks: { languageVersion: 0, blocks: top ? [top.block] : [] } } : sample(), ws.current);
  }, [load.n]); // eslint-disable-line react-hooks/exhaustive-deps

  return <div ref={host} className="blockly-host" />;
}
