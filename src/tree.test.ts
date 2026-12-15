import {
  buildTree,
  CollectionSummary,
  descendants,
  findNode,
  inheritReading,
  isFolderName,
  joinPath,
  planRename,
  splitPath,
  validateFolderName,
} from "./tree";

const col = (name: string, id = name): CollectionSummary => ({
  id,
  name,
  accessorIds: [],
  adminIds: [],
  mediumCount: 0,
});
const cols = (...names: string[]) => names.map((n) => col(n));

describe("isFolderName", () => {
  it.each(["/RH", " /RH"])("accepte %j", (n) => expect(isFolderName(n)).toBe(true));
  it.each(["RH / Contrats", "Logos", "/", " / "])("refuse %j", (n) =>
    expect(isFolderName(n)).toBe(false),
  );
});

describe("splitPath / joinPath", () => {
  it("normalise", () => {
    expect(splitPath(" /RH//Contrats / 2026 ")).toEqual(["RH", "Contrats", "2026"]);
    expect(splitPath("/RH/")).toEqual(["RH"]);
    expect(joinPath(["RH", "Contrats"])).toBe("/RH/Contrats");
    expect(joinPath([])).toBe("/");
  });
});

describe("buildTree", () => {
  it("ignore les collections sans marqueur et crée les intermédiaires", () => {
    const tree = buildTree(
      cols("/Finance", "/RH", "/RH/Contrats/2026", "Logos", "Achats / Ventes", "/"),
      [],
    );
    expect(tree.root.children.map((c) => c.name)).toEqual(["Finance", "RH"]);
    expect(tree.duplicates).toEqual([]);
    const contrats = findNode(tree, ["RH", "Contrats"]);
    expect(contrats?.collection).toBeNull();
    expect(contrats?.children.map((c) => c.name)).toEqual(["2026"]);
  });

  it("garde la première collection d'un doublon", () => {
    const [a, b] = cols("/RH/Contrats", "/RH / Contrats");
    const tree = buildTree([a, b], []);
    expect(findNode(tree, ["RH", "Contrats"])?.collection).toBe(a);
    expect(tree.duplicates).toEqual([b]);
  });

  it("parent invisible", () => {
    const tree = buildTree(cols("/RH/Contrats"), []);
    const rh = tree.root.children[0];
    expect(rh.collection).toBeNull();
    expect(rh.children[0].collection?.name).toBe("/RH/Contrats");
  });

  it("racine non vide", () => {
    const tree = buildTree(cols("/RH/Contrats", "/Finance"), ["RH"]);
    expect(tree.root.path).toEqual(["RH"]);
    expect(tree.root.name).toBe("RH");
    expect(tree.root.children.map((c) => c.name)).toEqual(["Contrats"]);
  });

  it("tri naturel", () => {
    const tree = buildTree(cols("/Doc 10", "/Doc 2"), []);
    expect(tree.root.children.map((c) => c.name)).toEqual(["Doc 2", "Doc 10"]);
  });

  it("descendants : le nœud puis sa descendance", () => {
    const tree = buildTree(cols("/A/B", "/A/C"), []);
    const a = findNode(tree, ["A"]);
    expect(descendants(a!).map((n) => n.name)).toEqual(["A", "B", "C"]);
  });
});

describe("inheritReading", () => {
  const names = (list: CollectionSummary[]) => list.map((c) => c.name);
  const visible = cols("/RH", "/RH/Contrats", "/Secret/Visible", "/Secret/Visible/Plus", "/Achats/2026", "Logos");

  it("garde une collection dont tous les dossiers au-dessus sont lisibles, et les collections hors dossiers", () => {
    expect(names(inheritReading(cols("/RH", "/RH/Contrats", "Logos"), null))).toEqual(["/RH", "/RH/Contrats", "Logos"]);
  });
  it("cache tout ce qui est sous un dossier illisible, garde ce qui est sous un dossier manquant, pour le recréer", () => {
    expect(names(inheritReading(visible, [...visible, col("/Secret")]))).toEqual(["/RH", "/RH/Contrats", "/Achats/2026", "Logos"]);
  });
  it("sans la liste complète, cache aussi ce qui est sous un dossier absent", () => {
    expect(names(inheritReading(visible, null))).toEqual(["/RH", "/RH/Contrats", "Logos"]);
  });
});

describe("planRename", () => {
  const tree = buildTree(
    cols("/RH/Contrats", "/RH/Contrats/2026", "/RH/Paie", "RH / Contrats"),
    [],
  );

  it("renomme les plus profondes d'abord, sans toucher aux collections sans marqueur", () => {
    const plan = planRename(tree, ["RH", "Contrats"], ["RH", "Juridique"]);
    expect(plan.ok && plan.changes.map((c) => c.newName)).toEqual([
      "/RH/Juridique/2026",
      "/RH/Juridique",
    ]);
  });

  it("refuse un nom existant", () => {
    expect(planRename(tree, ["RH", "Contrats"], ["RH", "Paie"])).toEqual({
      ok: false,
      reason: "exists",
    });
  });

  it("refuse de déplacer dans soi-même", () => {
    expect(planRename(tree, ["RH", "Contrats"], ["RH", "Contrats", "2026", "X"])).toEqual({
      ok: false,
      reason: "into-itself",
    });
  });

  it("not-found", () => {
    expect(planRename(tree, ["Nope"], ["X"])).toEqual({ ok: false, reason: "not-found" });
  });

  it("reprise après échec", () => {
    const t = buildTree(cols("/RH/Juridique/2026", "/RH/Contrats"), []);
    const plan = planRename(t, ["RH", "Contrats"], ["RH", "Juridique"]);
    expect(plan.ok && plan.changes.map((c) => c.newName)).toEqual(["/RH/Juridique"]);
  });

  it("ne renomme pas les doublons", () => {
    const t = buildTree(cols("/RH/Contrats", "/RH / Contrats"), []);
    const plan = planRename(t, ["RH", "Contrats"], ["RH", "Juridique"]);
    expect(plan.ok && plan.changes.map((c) => c.collection.id)).toEqual(["/RH/Contrats"]);
  });
});

describe("validateFolderName", () => {
  it("contrôle le nom", () => {
    expect(validateFolderName("", [])).toBe("empty");
    expect(validateFolderName("   ", [])).toBe("empty");
    expect(validateFolderName("a/b", [])).toBe("separator");
    expect(validateFolderName("x".repeat(200), [])).toBe("too-long");
    expect(validateFolderName("x".repeat(199), [])).toBeNull();
    expect(validateFolderName("Contrats", ["RH"])).toBeNull();
  });
});
