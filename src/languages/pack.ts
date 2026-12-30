import { BUILTIN_KINDS, type BuiltinKind, type CustomBlockDef, type LanguageConfigJSON } from '../types';
import {simulatorIssues} from './simulatorContract';

/** Built-in block ids a pack's categories may list, and the statement kind each one generates. */
export const BUILTIN_BLOCKS: Record<string, BuiltinKind | 'expr'> = {
  set_var: 'set', change_var: 'change', print: 'print', push: 'push', flow_repeat: 'repeat', flow_for: 'for', flow_while: 'while',
  flow_if: 'if', flow_ifelse: 'if', flow_break: 'break', flow_continue: 'continue',
  var_get: 'expr', num: 'expr', str: 'expr', binop: 'expr', not: 'expr', len: 'expr', idx: 'expr',
};

/** Placeholders each built-in template may use; anything else in braces is kept as literal text. */
export const PLACEHOLDERS: Record<BuiltinKind, string[]> = {
  set: ['name', 'value'], change: ['name', 'value'], print: ['value', 'fmt'], push: ['name', 'value'], repeat: ['times', 'iter'],
  for: ['name', 'from', 'to'], while: ['cond'], if: ['cond'], break: [], continue: [],
};

export const placeholdersOf = (t: string): string[] => [...t.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
const IDENT = /^[A-Za-z_]\w*$/;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export interface PackReport { pack?: LanguageConfigJSON; errors: string[]; warnings: string[] }
export const PACK_SCHEMA_VERSION=2;

// Older packs allowed a leading dot on the primary suffix. Normalize before
// choosing syntax blocks and keep the first spelling of each extension.
function migrateSuffixes(raw:Record<string,unknown>){
  const primary=typeof raw.fileExtension==='string'?raw.fileExtension.replace(/^\./,''):raw.fileExtension;
  const migrated={...raw,fileExtension:primary};
  if(!Array.isArray(raw.extensions)||!raw.extensions.every(x=>typeof x==='string'))return migrated;
  const seen=new Set([typeof primary==='string'?primary.toLowerCase():'']);
  const extensions=raw.extensions.map(x=>x.replace(/^\./,'')).filter(x=>{
    const key=x.toLowerCase();
    if(!key||!/^[-\w+]+$/.test(key))return true; // validation must still reject malformed aliases
    if(seen.has(key))return false;
    seen.add(key);
    return true;
  });
  return {...migrated,extensions};
}

/** Checks a language pack and says exactly what is wrong, with the JSON path. Never throws. */
export function validatePack(raw: unknown): PackReport {
  const errors: string[] = []; const warnings: string[] = [];
  const err = (p: string, m: string) => errors.push(`${p}: ${m}`); const warn = (p: string, m: string) => warnings.push(`${p}: ${m}`);
  if (!isObj(raw)) return { errors: ['The file must contain one JSON object (a language pack).'], warnings };
  const schema=raw.schema_version===undefined?1:raw.schema_version;
  if(schema!==1&&schema!==PACK_SCHEMA_VERSION)
    return {errors:['schema_version: unsupported pack format. Expected 1 or '+PACK_SCHEMA_VERSION+'.'],warnings};
  let p:Record<string,unknown>=schema===1?migrateSuffixes(raw):raw;
  if(p.collections!==undefined){
    const policy=p.collections;
    if(!isObj(policy)||typeof policy.assignment!=='string'||
      !['share','copy','move','fixed'].includes(policy.assignment)||
      (policy.negativeIndex!==undefined&&typeof policy.negativeIndex!=='boolean'))
      err('collections','expected assignment share, copy, move or fixed and an optional boolean negativeIndex');
  }
  const known = p.syntax !== undefined || ['py', 'js', 'c', 'cpp', 'lua', 'rs', 'r', 'rb', 'ts', 'java', 'cs'].includes(String(p.fileExtension).toLowerCase());
  const own = Array.isArray(p.customBlocks) ? (p.customBlocks as CustomBlockDef[]) : [];
  if (known && Array.isArray(p.categories) && (p.customBlocks === undefined || Array.isArray(p.customBlocks)) && !own.some((b) => b?.id === 'code' || b?.id === 'wrap')) {
    p = { ...p,
      categories: [...p.categories, { id: 'code', name: 'Syntax', colour: 210, blocks: ['code', 'wrap'] }],
      customBlocks: [...own,
        { id: 'code', category: 'code', shape: 'statement', dynamic: true, message: 'expression {code}', args: [{ name: 'code', kind: 'code' }], code: { open: '{code}' } },
        { id: 'wrap', category: 'code', shape: 'container', dynamic: true, message: '{head} {body} {tail}', args: [{ name: 'head', kind: 'code' }, { name: 'body', kind: 'body' }, { name: 'tail', kind: 'code' }], code: { open: '{head}', close: '{tail}' } }] };
  }
  if(isObj(p.syntax)&&p.syntax.templateReader===true&&Array.isArray(p.customBlocks)&&
      !p.customBlocks.some(b=>b?.id==='native_unit')){
    p={...p,customBlocks:[...p.customBlocks,{
      id:'native_unit',category:'code',shape:'statement',dynamic:true,nativeOnly:true,
      message:'native {code}',args:[{name:'code',kind:'code'}],code:{open:'{code}'},
      tooltip:'Source validated by the language parser. Use Native Run for this block.'
    }]};
  }
  const str = (k: string, req = true) => { const v = p[k]; if (typeof v === 'string' && v) return v; if (req) err(k, 'required text is missing'); return undefined; };
  const id = str('id'); const name = str('name');
  if (id && !/^[A-Za-z][\w-]*$/.test(id)) err('id', 'use letters, digits, - and _ only, starting with a letter');
  if (typeof p.indent !== 'string' || !p.indent) err('indent', 'required, e.g. "    " (four spaces)');
  const binary = str('binary'); if (binary && !['{a}', '{op}', '{b}'].every((x) => binary.includes(x))) err('binary', 'must contain {a}, {op} and {b}, e.g. "{a} {op} {b}"');
  const ext=typeof p.fileExtension==='string'?p.fileExtension:'';
  if(!/^[\w+-]+$/.test(ext))err('fileExtension','expected a file suffix such as "py"');

  const customs: CustomBlockDef[] = Array.isArray(p.customBlocks) ? (p.customBlocks as CustomBlockDef[]) : [];
  if (p.customBlocks !== undefined && !Array.isArray(p.customBlocks)) err('customBlocks', 'must be an array');
  const customIds = new Set<string>();

  customs.forEach((b, i) => {
    const at = `customBlocks[${i}]`;
    if (!isObj(b)) return err(at, 'must be an object');
    if (typeof b.id !== 'string' || !IDENT.test(b.id)) return err(`${at}.id`, 'required identifier (letters, digits, _)');
    if (customIds.has(b.id) || b.id in BUILTIN_BLOCKS) err(`${at}.id`, `"${b.id}" is already used`); customIds.add(b.id);
    if (!['statement', 'value', 'container'].includes(b.shape)) err(`${at}.shape`, 'must be "statement", "value" or "container"');
    if (typeof b.message !== 'string' || !b.message) err(`${at}.message`, 'required, e.g. "read number into {name}"');
    if (!isObj(b.code) || typeof b.code.open !== 'string') return err(`${at}.code.open`, 'required: the code this block generates');
    if (typeof b.category !== 'string') err(`${at}.category`, 'required');
    if (b.lesson !== undefined) {
      for (const field of ['title','source','hint','explanation'] as const) {
        const value = b.lesson?.[field];
        if (!isObj(b.lesson) || typeof value !== 'string' || !value.trim() || value.length > (field === 'source' ? 8000 : 600))
          err(at + '.lesson.' + field, 'expected non-empty lesson text within the length limit');
      }
    }
    if (b.topLevel !== undefined && typeof b.topLevel !== 'boolean') err(at + '.topLevel', 'expected a boolean');
    if (b.nativeOnly !== undefined && typeof b.nativeOnly !== 'boolean') err(at + '.nativeOnly', 'expected a boolean');
    if (b.args !== undefined && !Array.isArray(b.args)) return err(at + '.args', 'expected an array');
    if (b.defines !== undefined && (!Array.isArray(b.defines) || !b.defines.every(isObj))) return err(at + '.defines', 'expected an array of definitions');
    if (b.code.close !== undefined && typeof b.code.close !== 'string') return err(at + '.code.close', 'expected text');
    if (b.code.alts !== undefined && (!Array.isArray(b.code.alts) || !b.code.alts.every(x => typeof x === 'string'))) return err(at + '.code.alts', 'expected text templates');
    const args = Array.isArray(b.args) ? b.args : [];
    for(const issue of simulatorIssues(b))err(at+'.sim',issue);
    const names = new Set<string>();
    args.forEach((a, j) => {
      const aa = `${at}.args[${j}]`;
      if (!isObj(a) || typeof a.name !== 'string' || !IDENT.test(a.name)) return err(aa, 'needs an identifier "name"');
      if(a.inputType!==undefined){
        if(a.kind!=='input'||!['int','float','str','list'].includes(a.inputType))
          err(aa+'.inputType','expected int, float, str or list on an input socket');
        else if(a.default!==undefined){
          const valid=a.inputType==='str'?typeof a.default==='string':
            a.inputType==='list'?typeof a.default==='string'&&IDENT.test(a.default):
            a.inputType==='int'?Number.isSafeInteger(a.default):Number.isFinite(a.default);
          if(!valid)err(aa+'.default','invalid default for '+a.inputType+' input');
        }
      }
      if (a.pattern !== undefined) {
        if (typeof a.pattern !== 'string') err(aa + '.pattern', 'expected a regular expression');
        else try { new RegExp(a.pattern); } catch { err(aa + '.pattern', 'invalid regular expression'); }
      }
      if (names.has(a.name)) err(aa, `duplicate argument "${a.name}"`); names.add(a.name);
      if (!['field', 'name', 'number', 'dropdown', 'input', 'body', 'code'].includes(a.kind)) err(`${aa}.kind`, 'must be field, name, number, dropdown, input or body');
      if (a.kind === 'dropdown' && (!Array.isArray(a.options) || !a.options.length)) err(`${aa}.options`, 'a dropdown needs a list of options');
    });
    const inMsg = typeof b.message === 'string' ? placeholdersOf(b.message) : [];
    names.forEach((n) => { const c = inMsg.filter((x) => x === n).length; if (c !== 1) err(`${at}.message`, `{${n}} must appear exactly once (found ${c})`); });
    inMsg.forEach((n) => { if (!names.has(n)) err(`${at}.message`, `{${n}} is not a declared argument`); });
    const bodies = args.filter((a) => a?.kind === 'body').length;
    if (b.shape === 'container' && bodies !== 1) err(`${at}.args`, 'a container needs exactly one "body" argument');
    if (b.shape !== 'container' && bodies) err(`${at}.args`, 'only containers can have a "body" argument');
    [b.code.open, ...(b.code.alts ?? []), ...(b.code.close ? [b.code.close] : [])].forEach((t) => placeholdersOf(t).forEach((n) => { if (!names.has(n)) warn(`${at}.code`, `{${n}} is not an argument, so it is written literally`); }));
    (b.defines ?? []).forEach((d, j) => { const a = args.find((x) => x?.name === d.arg); if (!a || a.kind !== 'name') err(`${at}.defines[${j}]`, `"${d.arg}" must be an argument of kind "name"`); });
    if (b.shape === 'value' && b.sim!=='member_read' && b.sim!=='deref' && !(args.length===0&&/^[A-Za-z_]\w*$/.test(b.code.open)) && !/^[A-Za-z_][\w.:]*\((\{\w+\}(,\s*\{\w+\})*)?\)$/.test(b.code.open)) warn(`${at}.code.open`, 'value blocks are only recognised when typed code uses the form name({a}, {b}); this one is generate-only');
  });

  const templates = isObj(p.templates) ? p.templates : (err('templates', 'required object, e.g. { "set": { "open": "{name} = {value}" } }'), {});
  for (const [k, t] of Object.entries(templates)) {
    const at = `templates.${k}`;
    if (!(BUILTIN_KINDS as string[]).includes(k)) { err(at, `unknown statement "${k}" (use ${BUILTIN_KINDS.join(', ')}); blocks from your own language go in customBlocks`); continue; }
    if (!isObj(t) || typeof t.open !== 'string') { err(`${at}.open`, 'required'); continue; }
    if (t.alts !== undefined && (!Array.isArray(t.alts) || !t.alts.every(x => typeof x === 'string'))) err(at + '.alts', 'expected text templates');
    const ok = PLACEHOLDERS[k as BuiltinKind];
    for (const f of ['open', 'close', 'else', 'elseif'] as const) { const v = (t as Record<string, unknown>)[f]; if (v !== undefined && typeof v !== 'string') err(`${at}.${f}`, 'must be text'); else if (typeof v === 'string') placeholdersOf(v).forEach((n) => { if (!ok.includes(n) && !(f === 'elseif' && n === 'cond')) warn(`${at}.${f}`, `{${n}} is not a placeholder here, so it is written literally`); }); }
    if (typeof t.open === 'string' && k === 'set' && !t.open.includes('{name}')) err(`${at}.open`, 'needs {name}');
  }

  const cats = Array.isArray(p.categories) ? p.categories : (err('categories', 'required array'), []);
  const catIds = new Set<string>();
  cats.forEach((c, i) => {
    const at = `categories[${i}]`;
    if (!isObj(c) || typeof c.id !== 'string' || typeof c.name !== 'string' || !Array.isArray(c.blocks)) return err(at, 'needs id, name, colour and a blocks array');
    catIds.add(c.id);
    if (typeof c.colour !== 'number' && typeof c.colour !== 'string') err(`${at}.colour`, 'required: a hue 0-360 or a "#rrggbb" colour');
    (c.blocks as unknown[]).forEach((bid) => {
      if (typeof bid !== 'string') return err(`${at}.blocks`, 'block ids must be text');
      const kind = BUILTIN_BLOCKS[bid];
      if (!kind && !customIds.has(bid)) err(`${at}.blocks`, `unknown block "${bid}"`);
      else if (kind && kind !== 'expr' && !(templates as Record<string, unknown>)[kind]) warn(`${at}.blocks`, `"${bid}" is in the toolbox but ${name ?? 'this language'} has no "${kind}" template, so it will be marked unsupported`);
    });
  });
  customs.forEach((b, i) => { if (isObj(b) && typeof b.category === 'string' && !catIds.has(b.category)) err(`customBlocks[${i}].category`, `no category "${b.category}"`); });
  customs.forEach((b) => { if (isObj(b) && typeof b.id === 'string' && b.id!=='native_unit' && ![...cats].some((c) => isObj(c) && Array.isArray(c.blocks) && c.blocks.includes(b.id))) warn(`customBlocks.${b.id}`, 'is not listed in any category, so it will not appear in the toolbox'); });

  if (p.functions !== undefined) {
    const f = p.functions;
    if (!isObj(f) || !isObj(f.def) || typeof f.def.open !== 'string' || !['call', 'return', 'returnVoid'].every((k) => typeof f[k] === 'string')) err('functions', 'needs def.open, call, return and returnVoid');
  }
  if (p.syntax !== undefined) {
    const s = p.syntax;
    if (!isObj(s) || typeof s.grammar !== 'string' || !/^[a-z][\w-]*$/i.test(s.grammar)) err('syntax.grammar', 'expected a grammar identifier');
    else if (s.templateReader!==undefined&&typeof s.templateReader!=='boolean')err('syntax.templateReader','expected a boolean');
    else if (s.bodyNodes!==undefined&&(!Array.isArray(s.bodyNodes)||!s.bodyNodes.every(n=>typeof n==='string'&&n.trim())))err('syntax.bodyNodes','expected a list of syntax node names');
    else if (s.entryHeads!==undefined&&(!Array.isArray(s.entryHeads)||!s.entryHeads.every(n=>typeof n==='string'&&n.trim())))err('syntax.entryHeads','expected a list of entry point prefixes');
    else if (s.indentation!==undefined&&typeof s.indentation!=='boolean')err('syntax.indentation','expected a boolean');
    else if (s.topLevel !== undefined && typeof s.topLevel !== 'string') err('syntax.topLevel', 'expected a regular expression');
    else if (s.rules !== undefined && !(Array.isArray(s.rules) && s.rules.every((r) => isObj(r) && typeof r.node === 'string' && typeof r.message === 'string' && (r.text===undefined||typeof r.text==='string') && (r.parent===undefined||typeof r.parent==='string') && (r.within === undefined || Array.isArray(r.within)&&r.within.every(n=>typeof n==='string'))))) err('syntax.rules', 'each rule needs node and message; within is an optional list');
  }
  if (isObj(p.syntax) && typeof p.syntax.topLevel === 'string') {
    try { new RegExp(p.syntax.topLevel); } catch { err('syntax.topLevel', 'invalid regular expression'); }
  }
  if (!/^[\w+-]+$/.test(ext)) err('fileExtension', 'expected a file suffix');
  if (p.extensions !== undefined && (!Array.isArray(p.extensions) || !p.extensions.every(x => typeof x === 'string' && /^[\w+-]+$/.test(x)))) err('extensions', 'expected a list of file suffixes');
  if (p.modules !== undefined) {
    const m = p.modules;
    if (!isObj(m) || typeof m.import !== 'string' || !m.import.includes('{module}') ||
      typeof m.library !== 'string' || !m.library.includes('{lib}') ||
      ['declare', 'functionPrefix'].some(k => m[k] !== undefined && typeof m[k] !== 'string') ||
      (m.export !== undefined && typeof m.export !== 'string') ||
      (m.header !== undefined && typeof m.header !== 'boolean')) err('modules', 'expected import with {module}, library with {lib}, optional export text and header boolean');
  }
  if (p.project !== undefined) {
    const j = p.project;
    if (!isObj(j) || !['entry', 'source', 'dependency'].every((k) => typeof j[k] === 'string') || !isObj(j.files) || !Object.values(j.files).every((x) => typeof x === 'string')) err('project', 'needs entry, source, dependency and files');
    else {
      if (j.pinned !== undefined && (typeof j.pinned !== 'string' || !j.pinned.includes('{version}') || !j.pinned.includes('{lib}'))) err('project.pinned', 'must include {lib} and {version}');
      if (j.std !== undefined && (!Array.isArray(j.std) || !j.std.every(x => typeof x === 'string'))) err('project.std', 'expected library names');
      if (j.imports !== undefined && typeof j.imports !== 'boolean') err('project.imports', 'expected a boolean');
      if (j.separator !== undefined && typeof j.separator !== 'string') err('project.separator', 'expected text');
      if (!(j.source as string).includes('{file}')) err('project.source', 'must include {file}');
      for (const path of [j.entry as string, j.source as string, ...Object.keys(j.files)]) {
        if (path.split('/').some(part => !part || part.startsWith('.') || /[\\:\r\n]/.test(part)) || path === 'project.json') err('project', 'invalid or reserved output path ' + path);
      }
    }
  }
  if (p.boolToInt !== undefined) { if (typeof p.boolToInt !== 'string' || !p.boolToInt.includes('{a}')) err('boolToInt', 'must be text containing {a}, e.g. "int({a})"'); else if (!/^[A-Za-z_][\w.:]*\(\{a\}\)$/.test(p.boolToInt)) warn('boolToInt', 'use the form name({a}); other forms cannot be read back from typed code and will pile up on every edit'); }
  if (p.indexBase !== undefined && !Number.isInteger(p.indexBase)) err('indexBase', 'must be a whole number (0 or 1)');
  if (p.opTemplates !== undefined) { if (!isObj(p.opTemplates)) err('opTemplates', 'must be an object like { "/": "int({a} / {b})" }'); else for (const [o, t] of Object.entries(p.opTemplates)) if (typeof t !== 'string' || !t.includes('{a}') || !t.includes('{b}')) err(`opTemplates.${o}`, 'must contain {a} and {b}'); }
  if (p.iter !== undefined && !(Array.isArray(p.iter) && p.iter.every((x) => typeof x === 'string' && IDENT.test(x)))) err('iter', 'must be an array of identifiers');
  for (const k of ['prelude', 'postlude', 'skip'] as const) if (p[k] !== undefined && !(Array.isArray(p[k]) && (p[k] as unknown[]).every((x) => typeof x === 'string'))) err(k, 'must be an array of text lines');
  if (Array.isArray(p.skip)) (p.skip as string[]).forEach((s, i) => { try { new RegExp(s); } catch { err(`skip[${i}]`, 'is not a valid regular expression'); } });
  if (p.bodyIndent !== undefined && !(Number.isInteger(p.bodyIndent) && (p.bodyIndent as number) >= 0)) err('bodyIndent', 'must be a whole number, 0 or more');
  if (Array.isArray(p.prelude) && p.bodyIndent === undefined && p.prelude.some((l) => typeof l === 'string' && l.trimEnd().endsWith('{'))) warn('bodyIndent', 'prelude opens a block; set "bodyIndent": 1 to indent the program inside it');

  if (errors.length) return { errors, warnings };
  const pack = { ...(p as unknown as LanguageConfigJSON), schema_version:PACK_SCHEMA_VERSION, version: typeof p.version === 'string' ? p.version : '1.0', fileExtension: ext, customBlocks: customs };
  return { pack, errors, warnings };
}

export interface CustomRef { pack: LanguageConfigJSON; def: CustomBlockDef; key: string }
export const customKey = (packId: string, blockId: string) => `${packId}.${blockId}`;
export const indexCustom = (packs: LanguageConfigJSON[]): Map<string, CustomRef> => {
  const m = new Map<string, CustomRef>();
  for (const pack of packs) for (const def of pack.customBlocks ?? []) m.set(customKey(pack.id, def.id), { pack, def, key: customKey(pack.id, def.id) });
  return m;
};
