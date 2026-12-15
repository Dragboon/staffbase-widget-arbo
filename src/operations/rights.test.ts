import { getAccessors, getIdentity, type Accessor } from "../api/accessors";
import { listAllCollections, listCollections, updateCollection } from "../api/collections";
import { OperationError } from "./folders";
import { readRights, saveRights } from "./rights";

jest.mock("../api/accessors");
jest.mock("../api/collections");

const W = "https://w.example";
const person = (id: string): Accessor => ({ id, title: id.toUpperCase(), group: false });
const folder = (accessorIds: string[], adminIds: string[]) => ({ id: "rh", name: "/RH", accessorIds, adminIds, mediumCount: 0 });

beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(getIdentity).mockResolvedValue({ userId: "moi", everyoneId: "tous", admin: false, groupIds: [] });
  jest.mocked(getAccessors).mockImplementation(async (_url, ids) => ids.map(person));
});

describe("readRights", () => {
  it("lit la liste enregistrée, tous les utilisateurs si la plateforme y est", async () => {
    jest.mocked(listCollections).mockResolvedValue([folder(["moi", "tous", "ana"], ["moi"])]);
    expect(await readRights(W, "rh")).toEqual({
      userId: "moi",
      view: { mode: "all", people: [person("moi"), person("ana")] },
      manage: { mode: "selected", people: [person("moi")] },
    });
    expect(getAccessors).toHaveBeenCalledWith(W, ["moi", "ana"]);
  });
  it("rend la même liste à un autre utilisateur", async () => {
    jest.mocked(listCollections).mockResolvedValue([folder(["moi", "tous"], ["moi"])]);
    const { userId: first, ...mine } = await readRights(W, "rh");
    jest.mocked(getIdentity).mockResolvedValue({ userId: "collègue", everyoneId: "tous", admin: false, groupIds: [] });
    const { userId: second, ...theirs } = await readRights(W, "rh");
    expect([first, second]).toEqual(["moi", "collègue"]);
    expect(theirs).toEqual(mine);
  });
  it("échoue si le dossier n'existe plus", async () => {
    jest.mocked(listCollections).mockResolvedValue([]);
    await expect(readRights(W, "rh")).rejects.toMatchObject({ reason: "not-found" });
  });
});

describe("saveRights", () => {
  it("écrit la liste telle quelle, sans y ajouter la personne qui enregistre, avec le nom actuel du dossier", async () => {
    jest.mocked(listCollections).mockResolvedValue([{ ...folder(["py"], ["py"]), name: "/Ressources" }]);
    await saveRights(W, "rh", { view: { mode: "all", people: [person("ana")] }, manage: { mode: "selected", people: [person("py")] } });
    expect(updateCollection).toHaveBeenCalledWith(W, "rh", { name: "/Ressources", accessorIds: ["ana", "tous"], adminIds: ["py"] });
  });
  it("enregistrer sans rien changer ne change rien", async () => {
    const before = folder(["moi", "ana", "tous"], ["moi", "ana"]);
    jest.mocked(listCollections).mockResolvedValue([before]);
    await saveRights(W, "rh", await readRights(W, "rh"));
    expect(updateCollection).toHaveBeenCalledWith(W, "rh", { name: "/RH", accessorIds: before.accessorIds, adminIds: before.adminIds });
  });
  it("recopie les droits sur tous les sous-dossiers, même ceux que la personne ne voit pas, et continue après un refus", async () => {
    const refused = new Error("403");
    const sub = (id: string, name: string) => ({ ...folder([], []), id, name });
    jest.mocked(listCollections).mockResolvedValue([folder(["moi"], ["moi"]), sub("a", "/RH/A"), sub("x", "/RHX"), sub("l", "Logos")]);
    jest.mocked(listAllCollections).mockResolvedValue([sub("a", "/RH/A"), sub("b", "/RH/A/B")]);
    jest.mocked(updateCollection).mockImplementation(async (_url, id) => {
      if (id === "a") throw refused;
      return folder([], []);
    });
    const rights = { view: { mode: "all" as const, people: [] }, manage: { mode: "selected" as const, people: [person("py")] } };
    expect(await saveRights(W, "rh", rights, true)).toEqual({ updated: 2, failed: [{ name: "/RH/A", error: refused }] });
    const body = (name: string) => ({ name, accessorIds: ["tous"], adminIds: ["py"] });
    expect(jest.mocked(updateCollection).mock.calls.map(([, id, input]) => [id, input])).toEqual([
      ["rh", body("/RH")],
      ["a", body("/RH/A")],
      ["b", body("/RH/A/B")],
    ]);
  });
  it("sans la liste complète, recopie sur les sous-dossiers visibles ; dossier refusé, rien d'autre n'est touché", async () => {
    jest.mocked(listCollections).mockResolvedValue([folder(["moi"], ["moi"]), { ...folder([], []), id: "a", name: "/RH/A" }]);
    jest.mocked(listAllCollections).mockRejectedValue(new Error("403"));
    jest.mocked(updateCollection).mockResolvedValue(folder([], []));
    const rights = { view: { mode: "selected" as const, people: [person("moi")] }, manage: { mode: "selected" as const, people: [person("moi")] } };
    expect(await saveRights(W, "rh", rights, true)).toEqual({ updated: 2, failed: [] });
    jest.mocked(updateCollection).mockReset().mockRejectedValueOnce(new Error("403"));
    await expect(saveRights(W, "rh", rights, true)).rejects.toThrow("403");
    expect(updateCollection).toHaveBeenCalledTimes(1);
  });
  it("n'écrit rien si le dossier n'existe plus", async () => {
    jest.mocked(listCollections).mockResolvedValue([]);
    await expect(saveRights(W, "rh", { view: { mode: "all", people: [] }, manage: { mode: "selected", people: [person("moi")] } })).rejects.toBeInstanceOf(OperationError);
    expect(updateCollection).not.toHaveBeenCalled();
  });
});
