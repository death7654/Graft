import * as Blockly from 'blockly';

export const breakpoints = new Set<string>();
export const changed = 'graft-breakpoints';

export function registerBreakpointMenu() {
  const menu = Blockly.ContextMenuRegistry.registry;
  if (menu.getItem('graft-breakpoint')) return;
  menu.register({
    id: 'graft-breakpoint', weight: 0, scopeType: Blockly.ContextMenuRegistry.ScopeType.BLOCK,
    displayText: (s) => (breakpoints.has(s.block!.id) ? 'Remove breakpoint' : 'Add breakpoint'),
    preconditionFn: () => 'enabled',
    callback: (s) => {
      const b = s.block!;
      const on = !breakpoints.delete(b.id);
      if (on) breakpoints.add(b.id);
      b.setWarningText(on ? 'Breakpoint' : null);
      window.dispatchEvent(new Event(changed));
    },
  });
}
