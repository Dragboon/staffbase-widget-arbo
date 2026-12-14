import { ApiError } from "../api/http";
import { getIdentity } from "../api/accessors";
import { createCollection, deleteCollection, getCollectionFiles, updateCollection } from "../api/collections";
import { buildTree, findNode, type CollectionSummary } from "../tree";
import { createFolder, deleteFolder, OperationError, renameFolder } from "./folders";

jest.mock("../api/accessors");
jest.mock("../api/collections");

const W = "https://w.example";
const col = (id: string, name: string, extra: Partial<CollectionSummary> = {}): CollectionSummary => ({
  id,
  name,
  accessorIds: [],
  adminIds: [],
  mediumCount: 0,
  ...extra,
});
const create = createCollection as jest.Mock;
const update = updateCollection as jest.Mock;
const remove = deleteCollection as jest.Mock;
const files = getCollectionFiles as jest.Mock;
const identity = getIdentity as jest.Mock;
const reason = async (p: Promise<unknown>) => p.then(() => null, (e: OperationError) => e);

beforeEach(() => jest.resetAllMocks());

describe("createFolder", () => {
  const tree = buildTree([col("rh", "/RH", { accessorIds: ["g1"], adminIds: ["g2"] }), col("x", "/RH/Existe")], []);

  it("copie les droits du parent", async () => {
    create.mockResolvedValue(col("n", "/RH/Contrats"));
    await createFolder(W, tree, findNode(tree, ["RH"])!, " Contrats ");
    expect(create).toHaveBeenCalledWith(W, { name: "/RH/Contrats", accessorIds: ["g1"], adminIds: ["g2"] });
  });

  it("refuse un dossier existant", async () => {
    const e = await reason(createFolder(W, tree, findNode(tree, ["RH"])!, "Existe"));
    expect(e).toMatchObject({ reason: "exists" });
    expect(create).not.toHaveBeenCalled();
  });

  it("refuse un nom invalide", async () => {
    const e = await reason(createFolder(W, tree, findNode(tree, ["RH"])!, "a/b"));
    expect(e).toMatchObject({ reason: "invalid-name", detail: "separator" });
  });

  it("hérite de l'ancêtre le plus proche ayant une collection", async () => {
    const t = buildTree([col("rh", "/RH", { accessorIds: ["g1"], adminIds: ["g2"] }), col("d", "/RH/A/B/C")], []);
    create.mockResolvedValue(col("n", "/RH/A/Z"));
    await createFolder(W, t, findNode(t, ["RH", "A"])!, "Z");
    expect(create).toHaveBeenCalledWith(W, { name: "/RH/A/Z", accessorIds: ["g1"], adminIds: ["g2"] });
  });

  it("à la racine : lisible par tous, géré par le seul créateur (ajouté par la plateforme)", async () => {
    const t = buildTree([], []);
    identity.mockResolvedValue({ userId: "moi", everyoneId: "plateforme" });
    create.mockResolvedValue(col("n", "/A"));
    await createFolder(W, t, t.root, "A");
    expect(create).toHaveBeenCalledWith(W, { name: "/A", accessorIds: ["plateforme"], adminIds: [] });
  });

  it("à la racine, sans identifiant de plateforme : rien n'est créé", async () => {
    const t = buildTree([], []);
    const err = new ApiError(502, "no");
    identity.mockRejectedValue(err);
    expect(await reason(createFolder(W, t, t.root, "A"))).toBe(err);
    expect(create).not.toHaveBeenCalled();
  });

  it("sous un parent sans collection visible, peut-être restreint : droits vides", async () => {
    const t = buildTree([col("c", "/RH/Contrats", { accessorIds: ["g1"] })], []);
    create.mockResolvedValue(col("n", "/RH/Paie"));
    await createFolder(W, t, findNode(t, ["RH"])!, "Paie");
    expect(create).toHaveBeenCalledWith(W, { name: "/RH/Paie", accessorIds: [], adminIds: [] });
    expect(identity).not.toHaveBeenCalled();
  });
});

describe("renameFolder", () => {
  const tree = buildTree(
    [
      col("a", "/A", { accessorIds: ["g"] }),
      col("b", "/A/B", { accessorIds: ["gb"], adminIds: ["ab"] }),
      col("c", "/A/B/C", { accessorIds: ["gc"], adminIds: ["ac"] }),
    ],
    [],
  );

  it("renomme dans l'ordre du plan, chaque collection garde ses droits", async () => {
    update.mockResolvedValue(col("x", "x"));
    const r = await renameFolder(W, tree, ["A", "B"], ["Z"]);
    expect(r).toEqual({ done: 2, failed: null, skipped: 0 });
    expect(update.mock.calls).toEqual([
      [W, "c", { name: "/Z/C", accessorIds: ["gc"], adminIds: ["ac"] }],
      [W, "b", { name: "/Z", accessorIds: ["gb"], adminIds: ["ab"] }],
    ]);
  });

  it("s'arrête au premier échec", async () => {
    const err = new ApiError(403, "no");
    update.mockResolvedValueOnce(col("x", "x")).mockRejectedValueOnce(err);
    const r = await renameFolder(W, tree, ["A"], ["Z"]);
    expect(r).toEqual({ done: 1, failed: { name: "/A/B", error: err }, skipped: 1 });
    expect(update).toHaveBeenCalledTimes(2);
  });

  it("refuse un descendant trop long, sans appel", async () => {
    const e = await reason(renameFolder(W, tree, ["A"], ["x".repeat(198)]));
    expect(e).toMatchObject({ reason: "invalid-name", detail: "too-long" });
    expect(update).not.toHaveBeenCalled();
  });

  it("refuse une destination vide", async () => {
    const e = await reason(renameFolder(W, tree, ["A"], []));
    expect(e).toMatchObject({ reason: "invalid-name" });
    expect(update).not.toHaveBeenCalled();
  });

  it("propage la raison du plan", async () => {
    expect(await reason(renameFolder(W, tree, ["A"], ["A", "B"]))).toMatchObject({ reason: "into-itself" });
    expect(await reason(renameFolder(W, tree, ["Q"], ["R"]))).toMatchObject({ reason: "not-found" });
  });
});

describe("deleteFolder", () => {
  const tree = buildTree([col("a", "/A"), col("b", "/A/B"), col("f", "/F", { mediumCount: 2 }), col("e", "/E")], []);

  it("refuse un dossier non vide", async () => {
    for (const p of [["A"], ["F"]]) {
      expect(await reason(deleteFolder(W, findNode(tree, p)!))).toMatchObject({ reason: "not-empty" });
    }
    expect(remove).not.toHaveBeenCalled();
  });

  it("refuse un nœud sans collection", async () => {
    const t = buildTree([col("c", "/X/Y")], []);
    expect(await reason(deleteFolder(W, findNode(t, ["X"])!))).toMatchObject({ reason: "not-found" });
  });

  it("relit les fichiers juste avant : refuse s'il y en a, même si l'arbre en compte 0", async () => {
    const pdf = { id: "m1", name: "a.pdf", url: null, mimeType: null, size: null, date: null, thumbnail: null };
    files.mockResolvedValueOnce({ files: [pdf], unrecognized: 0, sampleKeys: [] }).mockResolvedValueOnce({ files: [], unrecognized: 1, sampleKeys: [] });
    for (let i = 0; i < 2; i++) {
      expect(await reason(deleteFolder(W, findNode(tree, ["E"])!))).toMatchObject({ reason: "not-empty" });
    }
    expect(files).toHaveBeenCalledWith(W, "e");
    expect(remove).not.toHaveBeenCalled();
  });

  it("supprime un dossier vide", async () => {
    files.mockResolvedValue({ files: [], unrecognized: 0, sampleKeys: [] });
    remove.mockResolvedValue(undefined);
    await deleteFolder(W, findNode(tree, ["E"])!);
    expect(remove).toHaveBeenCalledWith(W, "e");
  });
});
