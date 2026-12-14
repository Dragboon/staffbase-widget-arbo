/** Staffbase style tout `<button>` : chacun doit porter `dex-btn` et aucun style en ligne ne doit toucher aux propriétés réinitialisées. */
export function expectNeutralButtons(root: ParentNode): void {
  const inline = /(^|;)\s*(width|margin|display|position|font-size|line-height|padding|background|border|color)[\w-]*\s*:/;
  root.querySelectorAll("button").forEach((button) => {
    expect(button).toHaveClass("dex-btn");
    expect(button.getAttribute("style") ?? "").not.toMatch(inline);
  });
}
