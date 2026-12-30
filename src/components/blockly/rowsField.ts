import * as Blockly from 'blockly';

export const rowEditors = new WeakMap<Blockly.Workspace, (block: Blockly.Block) => void>();

class RowsField extends Blockly.FieldTextInput {
  static override fromJson(options: Parameters<typeof Blockly.FieldTextInput.fromJson>[0]) {
    return new RowsField(options.text);
  }

  protected override showEditor_(event?: Event, quiet?: boolean) {
    const block = this.getSourceBlock();
    const open = block && rowEditors.get(block.workspace);
    if (block && open) open(block);
    else if (!block?.isInFlyout) super.showEditor_(event, quiet);
  }
}

if (!Blockly.registry.hasItem(Blockly.registry.Type.FIELD, 'graft_rows')) {
  Blockly.fieldRegistry.register('graft_rows', RowsField);
}
