import type { LanguageConfigJSON } from '../types';

export interface Library { name: string; version?: string; alias?: string; raw?: boolean }

// Keep explicit source imports intact when importing existing projects.
export function library(spec: string): Library | undefined {
  const text = spec.trim();
  if (/^(?:#include |from |import |const |local |require[ (]|library\(|use )/.test(text)) {
    const name = /^(?:from|import|use)\s+([\w-]+)/.exec(text)?.[1] ??
      /(?:require|library)\s*\(?\s*["']?([@\w./-]+)/.exec(text)?.[1];
    return { name: name ?? '', raw: true };
  }
  const match = /^((?:@[\w.-]+\/)?[A-Za-z_][\w./-]*)(?:@([~^]?\d+(?:\.\d+){0,2}(?:-[\w.-]+)?))?(?:\s+as\s+([A-Za-z_]\w*))?$/.exec(text);
  if (!match || match[1].includes('..')) return;
  return { name: match[1], version: match[2], alias: match[3] };
}

export function importLine(spec: string, lang: LanguageConfigJSON) {
  const item = library(spec);
  if (!item || item.raw) return spec.trim();
  const { name, alias } = item;
  const binding = alias ?? name.split('/').pop()!.replace(/\W/g, '_');
  if(lang.id==='rust')return 'use '+name.replace(/-/g,'_')+(alias?' as '+alias:'')+';';
  const template = lang.modules?.library ?? '{lib}';
  return template.replace(/\{binding\}/g, binding).replace(/\{alias\}/g, alias ? ' as ' + alias : '').replace(/\{lib\}/g, name);
}

export function dependencies(specs: Iterable<string>, lang: LanguageConfigJSON, warnings: Set<string>) {
  const project = lang.project;
  if (!project?.dependency) return '';
  const versions = new Map<string, string | undefined>();
  for (const spec of specs) {
    const item = library(spec);
    if (!item?.name) continue;
    const name = project.packageRoot === 'dot' ? item.name.split('.')[0] : item.name;
    if (project.std?.includes(name) || !/^(?:@[\w.-]+\/)?[\w.-]+$/.test(name)) continue;
    const previous = versions.get(name);
    if (previous && item.version && previous !== item.version) warnings.add('Conflicting versions of ' + name + '. Using ' + previous);
    versions.set(name, previous ?? item.version);
  }
  return [...versions].map(([name, version]) => {
    const template = version && project.pinned ? project.pinned : project.dependency;
    if (version && !project.pinned) warnings.add(lang.name + ' does not specify a version template for ' + name);
    return template.replace(/\{lib\}/g, name).replace(/\{version\}/g, version ?? '*');
  }).join(project.separator ?? '\n');
}
