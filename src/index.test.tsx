import { WIDGET_ATTRIBUTES } from "./configuration-schema";

describe("Block registration", () => {
  it("defines the document-explorer block with the form attributes", async () => {
    const defineBlock = jest.fn();
    window.defineBlock = defineBlock;
    await import("./index");
    expect(defineBlock).toHaveBeenCalledTimes(1);
    const { blockDefinition } = defineBlock.mock.calls[0][0];
    expect(blockDefinition.name).toBe("document-explorer");
    expect(blockDefinition.label).toBe("Explorateur de documents");
    expect(blockDefinition.attributes).toEqual(WIDGET_ATTRIBUTES);
  });
});
