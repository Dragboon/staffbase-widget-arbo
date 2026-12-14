import { getAccessors, getIdentity, type Accessor } from "../api/accessors";
import { listCollections, updateCollection } from "../api/collections";
import { OperationError } from "./folders";
import { readRights, saveRights } from "./rights";

jest.mock("../api/accessors");
jest.mock("../api/collections");

const W = "https://w.example";
const person = (id: string): Accessor => ({ id, title: id.toUpperCase(), group: false });
const folder = (accessorIds: string[], adminIds: string[]) => ({ id: "rh", name: "/RH", accessorIds, adminIds, mediumCount: 0 });

beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(getIdentity).mockResolvedValue({ userId: "moi", everyoneId: "tous" });
  jest.mocked(getAccessors).mockImplementation(async (_url, ids) => ids.map(person));
});

describe("readRights", () => {
  it("lit les droits comme Studio : aucun si la personne est seule, tous si la plateforme y est, sinon la sélection", async () => {
    jest.mocked(listCollections).mockResolvedValueOnce([folder(["moi", "tous", "ana"], ["moi"])]);
    expect(await readRights(W, "rh")).toEqual({ view: { mode: "all", people: [person("ana")] }, manage: { mode: "none", people: [] } });
    jest.mocked(listCollections).mockResolvedValueOnce([folder(["ana", "py"], ["moi", "py"])]);
    expect(await readRights(W, "rh")).toEqual({ view: { mode: "selected", people: [person("ana"), person("py")] }, manage: { mode: "selected", people: [person("py")] } });
    expect(getAccessors).toHaveBeenLastCalledWith(W, ["ana", "py"]);
  });
  it("échoue si le dossier n'existe plus", async () => {
    jest.mocked(listCollections).mockResolvedValue([]);
    await expect(readRights(W, "rh")).rejects.toMatchObject({ reason: "not-found" });
  });
});

describe("saveRights", () => {
  it("écrit les droits comme Studio, la personne garde toujours les siens, avec le nom actuel du dossier", async () => {
    jest.mocked(listCollections).mockResolvedValue([{ ...folder(["moi"], ["moi"]), name: "/Ressources" }]);
    await saveRights(W, "rh", { view: { mode: "all", people: [person("ana")] }, manage: { mode: "selected", people: [person("py"), person("moi")] } });
    expect(updateCollection).toHaveBeenCalledWith(W, "rh", { name: "/Ressources", accessorIds: ["moi", "tous"], adminIds: ["moi", "py"] });
    await saveRights(W, "rh", { view: { mode: "none", people: [person("ana")] }, manage: { mode: "none", people: [] } });
    expect(updateCollection).toHaveBeenLastCalledWith(W, "rh", { name: "/Ressources", accessorIds: ["moi"], adminIds: ["moi"] });
  });
  it("n'écrit rien si le dossier n'existe plus", async () => {
    jest.mocked(listCollections).mockResolvedValue([]);
    await expect(saveRights(W, "rh", { view: { mode: "all", people: [] }, manage: { mode: "none", people: [] } })).rejects.toBeInstanceOf(OperationError);
    expect(updateCollection).not.toHaveBeenCalled();
  });
});
