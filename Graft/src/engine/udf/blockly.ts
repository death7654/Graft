import * as Blockly from "blockly";
import type { UdfDefinition } from "../../types/udf";

const registered = new Set<string>();
export const udfBlockType = (name: string) => `udf_call_${name}`;

/** Call after every registry change. Removes stale blocks, (re)defines current ones. */
export function syncUdfBlocks(udfs: UdfDefinition[]) {
  const live = new Set(udfs.map((u) => udfBlockType(u.name)));
  for (const t of registered) if (!live.has(t)) { delete Blockly.Blocks[t]; registered.delete(t); }
  for (const u of udfs) {
    const type = udfBlockType(u.name);
    Blockly.Blocks[type] = {
      init(this: Blockly.Block) {
        this.appendDummyInput().appendField(u.name);
        u.params.forEach((p) => this.appendValueInput(`ARG_${p}`).setAlign(Blockly.inputs.Align.RIGHT).appendField(p));
        this.setInputsInline(true);
        this.setOutput(true, null);
        this.setColour(290);
        this.setTooltip(u.meta.description ?? `${u.name}(${u.params.join(", ")})`);
      },
    };
    registered.add(type);
  }
}

/** Merge into your toolbox JSON: toolbox.contents.push(udfToolboxCategory(udfs)). */
export const udfToolboxCategory = (udfs: UdfDefinition[]) => ({
  kind: "category",
  name: "My Functions",
  colour: "290",
  contents: udfs.map((u) => ({ kind: "block", type: udfBlockType(u.name) })),
});

/** Hook into your existing generator, e.g. registerUdfGenerators(myGen, udfs, myGen.ORDER_FUNCTION_CALL). */
export function registerUdfGenerators(
  gen: { forBlock: Record<string, any>; valueToCode: (b: any, n: string, o: number) => string },
  udfs: UdfDefinition[],
  order: number,
) {
  for (const u of udfs) {
    gen.forBlock[udfBlockType(u.name)] = (block: any) => [
      `${u.name}(${u.params.map((p) => gen.valueToCode(block, `ARG_${p}`, 0) || "null").join(", ")})`,
      order,
    ];
  }
}