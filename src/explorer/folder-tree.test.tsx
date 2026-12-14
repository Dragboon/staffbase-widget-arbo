import React from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";

import { buildTree, CollectionSummary } from "../tree";
import { FolderTreeView, nearestNode, prune, remap, withAncestors } from "./folder-tree";

const c = (id: string, name: string): CollectionSummary => ({ id, name, accessorIds: [], adminIds: [], mediumCount: 0 });
const tree = buildTree([c("rh", "/RH"), c("contrats", "/RH/Contrats"), c("finance", "/Finance")], []);

const onOpen = jest.fn();
const onToggle = jest.fn();
const props = (o: { openPath?: string[]; expanded?: Set<string> }) => ({
  root: tree.root,
  rootLabel: "Tous les dossiers",
  label: "Dossiers",
  openPath: o.openPath ?? [],
  expanded: o.expanded ?? new Set(["/"]),
  onOpen,
  onToggle,
});
const renderTree = (o: Parameters<typeof props>[0]) => render(<FolderTreeView {...props(o)} />);
const item = (name: string) => screen.getByRole("treeitem", { name });

beforeEach(() => jest.clearAllMocks());

describe("FolderTreeView", () => {
  it("renders the root and the unfolded folders as a tree, with levels and the open folder selected", () => {
    renderTree({ openPath: ["RH"], expanded: new Set(["/", "/RH"]) });
    const items = within(screen.getByRole("tree", { name: "Dossiers" })).getAllByRole("treeitem");
    expect(items.map((i) => i.getAttribute("aria-level"))).toEqual(["1", "2", "2", "3"]);
    expect(item("RH")).toHaveAttribute("aria-expanded", "true");
    expect(item("RH")).toHaveAttribute("aria-selected", "true");
    expect(item("Finance")).not.toHaveAttribute("aria-expanded");
    expect(items.filter((i) => i.tabIndex === 0)).toEqual([item("RH")]);
  });

  it("moves the focus with ↑ ↓ Home End without opening anything", () => {
    renderTree({ openPath: ["RH"], expanded: new Set(["/", "/RH"]) });
    const tabStops = () => screen.getAllByRole("treeitem").filter((i) => i.tabIndex === 0);
    fireEvent.keyDown(item("RH"), { key: "ArrowDown" });
    expect(item("Contrats")).toHaveFocus();
    expect(tabStops()).toEqual([item("Contrats")]);
    fireEvent.keyDown(item("Contrats"), { key: "ArrowUp" });
    expect(item("RH")).toHaveFocus();
    fireEvent.keyDown(item("RH"), { key: "ArrowUp" });
    expect(item("Finance")).toHaveFocus();
    fireEvent.keyDown(item("Finance"), { key: "End" });
    expect(item("Contrats")).toHaveFocus();
    fireEvent.keyDown(item("Contrats"), { key: "Home" });
    expect(item("Tous les dossiers")).toHaveFocus();
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("→ unfolds a folded folder then enters it; ← folds an unfolded folder or goes up", () => {
    const { rerender } = renderTree({ openPath: ["RH"], expanded: new Set(["/"]) });
    item("RH").focus();
    fireEvent.keyDown(item("RH"), { key: "ArrowRight" });
    expect(onToggle).toHaveBeenCalledWith(["RH"]);
    rerender(<FolderTreeView {...props({ openPath: ["RH"], expanded: new Set(["/", "/RH"]) })} />);
    fireEvent.keyDown(item("RH"), { key: "ArrowRight" });
    expect(item("Contrats")).toHaveFocus();
    fireEvent.keyDown(item("Contrats"), { key: "ArrowLeft" });
    expect(item("RH")).toHaveFocus();
    onToggle.mockClear();
    fireEvent.keyDown(item("RH"), { key: "ArrowLeft" });
    expect(onToggle).toHaveBeenCalledWith(["RH"]);
  });

  it("opens with Enter or Space, or a click on the name; a click on the chevron only folds or unfolds", () => {
    renderTree({ expanded: new Set(["/"]) });
    fireEvent.keyDown(item("Finance"), { key: "Enter" });
    fireEvent.keyDown(item("Finance"), { key: " " });
    fireEvent.click(screen.getByText("Finance"));
    expect(onOpen).toHaveBeenCalledTimes(3);
    expect(onOpen).toHaveBeenCalledWith(["Finance"]);
    onOpen.mockClear();
    fireEvent.click(item("RH").querySelector("[aria-hidden]")!);
    expect(onToggle).toHaveBeenCalledWith(["RH"]);
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("opens a folder without subfolders from the empty place of its chevron too", () => {
    renderTree({});
    fireEvent.click(item("Finance").querySelector("[aria-hidden]")!);
    expect(onOpen).toHaveBeenCalledWith(["Finance"]);
    expect(onToggle).not.toHaveBeenCalled();
  });

  it.each(["altKey", "ctrlKey", "metaKey"])("leaves the keys pressed with %s to the browser", (modifier) => {
    renderTree({ openPath: ["RH"], expanded: new Set(["/", "/RH"]) });
    item("RH").focus();
    for (const key of ["ArrowLeft", "ArrowRight", "ArrowDown", "Home", "Enter"]) {
      // `fireEvent` rend false quand le navigateur est empêché d'agir.
      expect(fireEvent.keyDown(item("RH"), { key, [modifier]: true })).toBe(true);
    }
    expect(item("RH")).toHaveFocus();
    expect(onToggle).not.toHaveBeenCalled();
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("names a folder whose name contains spaces", () => {
    const spaced = buildTree([c("rhu", "/Ressources humaines")], []);
    render(<FolderTreeView {...props({})} root={spaced.root} />);
    const ref = item("Ressources humaines").getAttribute("aria-labelledby")!;
    expect(ref).not.toMatch(/\s/);
    expect(document.getElementById(ref)).toHaveTextContent("Ressources humaines");
  });

  it("moves the single tab stop to the open folder when openPath changes from outside", () => {
    const { rerender } = renderTree({ openPath: ["RH"], expanded: new Set(["/", "/RH"]) });
    rerender(<FolderTreeView {...props({ openPath: ["Finance"], expanded: new Set(["/", "/RH"]) })} />);
    expect(screen.getAllByRole("treeitem").filter((i) => i.tabIndex === 0)).toEqual([item("Finance")]);
  });

  it("keeps a single tab stop on the parent when the focused folder is folded away", () => {
    const { rerender } = renderTree({ openPath: ["RH", "Contrats"], expanded: new Set(["/", "/RH"]) });
    item("Contrats").focus();
    rerender(<FolderTreeView {...props({ openPath: ["RH", "Contrats"], expanded: new Set(["/"]) })} />);
    expect(item("RH").tabIndex).toBe(0);
    expect(screen.getAllByRole("treeitem").filter((i) => i.tabIndex === 0)).toHaveLength(1);
  });
});

describe("expanded helpers", () => {
  it("unfolds a path with its parents, moves keys on a rename, forgets the missing ones, and finds the nearest present folder", () => {
    expect(withAncestors(new Set(), ["RH", "Contrats"])).toEqual(new Set(["/", "/RH", "/RH/Contrats"]));
    expect(remap(new Set(["/", "/RH", "/RH/Contrats", "/Finance"]), ["RH"], ["Finance", "RH"])).toEqual(
      new Set(["/", "/Finance/RH", "/Finance/RH/Contrats", "/Finance"]),
    );
    expect(prune(new Set(["/", "/RH", "/Absent"]), tree)).toEqual(new Set(["/", "/RH"]));
    expect(nearestNode(tree, ["RH", "Absent", "X"]).path).toEqual(["RH"]);
  });
});
