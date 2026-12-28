import python from '../packs/python.json';

export function arrays(templates: Record<string, string>, close: string) {
  return python.customBlocks.filter(d => Object.prototype.hasOwnProperty.call(templates, d.id))
    .map(d => ({ ...d, code: { open: templates[d.id], close: d.shape === 'container' ? close : undefined } }));
}
