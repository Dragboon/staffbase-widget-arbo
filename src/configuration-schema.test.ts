import { uiSchema, WIDGET_ATTRIBUTES } from "./configuration-schema";

describe("configuration schema", () => {
  it("declares the attributes in form order", () => {
    expect(WIDGET_ATTRIBUTES).toEqual(["root-path", "heading", "sort", "show-details", "allow-edit"]);
    expect(uiSchema["ui:order"]).toEqual(WIDGET_ATTRIBUTES);
  });
});
