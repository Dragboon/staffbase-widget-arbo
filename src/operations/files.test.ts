import { addEntries, removeEntries } from "../api/collections";
import { uploadMedium } from "../api/media";
import type { CollectionSummary } from "../tree";
import { moveFile, uploadFiles } from "./files";

jest.mock("../api/collections");
jest.mock("../api/media");

const W = "https://w.example";
const folder: CollectionSummary = { id: "f1", name: "/RH", accessorIds: [], adminIds: [], mediumCount: 0 };
const upload = uploadMedium as jest.Mock;
const add = addEntries as jest.Mock;
const remove = removeEntries as jest.Mock;
const file = (name: string) => new File(["x"], name);

beforeEach(() => jest.resetAllMocks());

describe("uploadFiles", () => {
  it("ajoute les fichiers déposés et signale l'échec du second", async () => {
    const err = new Error("boom");
    upload.mockResolvedValueOnce("m1").mockRejectedValueOnce(err);
    const progress = jest.fn();
    const report = await uploadFiles(W, folder, [file("a.pdf"), file("b.pdf")], progress);
    expect(add).toHaveBeenCalledTimes(1);
    expect(add).toHaveBeenCalledWith(W, "f1", ["m1"]);
    expect(report).toEqual({ added: ["m1"], failed: [{ name: "b.pdf", error: err }] });
    expect(progress.mock.calls).toEqual([[1, 2], [2, 2]]);
  });

  it("n'appelle pas addEntries si tout échoue", async () => {
    upload.mockRejectedValue(new Error("x"));
    const report = await uploadFiles(W, folder, [file("a.pdf")]);
    expect(add).not.toHaveBeenCalled();
    expect(report.added).toEqual([]);
    expect(report.failed).toHaveLength(1);
  });

  it("liste les fichiers déposés en échec si addEntries rejette", async () => {
    const e1 = new Error("upload");
    const e2 = new Error("add");
    upload.mockRejectedValueOnce(e1).mockResolvedValueOnce("m2");
    add.mockRejectedValue(e2);
    const report = await uploadFiles(W, folder, [file("a.pdf"), file("b.pdf")]);
    expect(report).toEqual({
      added: [],
      failed: [{ name: "a.pdf", error: e1 }, { name: "b.pdf", error: e2 }],
    });
  });

  it("ne fait rien sans fichier", async () => {
    expect(await uploadFiles(W, folder, [])).toEqual({ added: [], failed: [] });
    expect(upload).not.toHaveBeenCalled();
    expect(add).not.toHaveBeenCalled();
  });
});

describe("moveFile", () => {
  it("ajoute à la cible avant de retirer de la source", async () => {
    const order: string[] = [];
    add.mockImplementation(async () => void order.push("add"));
    remove.mockImplementation(async () => void order.push("remove"));
    expect(await moveFile(W, "m1", "a", "b")).toBe(true);
    expect(order).toEqual(["add", "remove"]);
    expect(add).toHaveBeenCalledWith(W, "b", ["m1"]);
    expect(remove).toHaveBeenCalledWith(W, "a", ["m1"]);
  });

  it("ne retire pas si l'ajout échoue", async () => {
    add.mockRejectedValue(new Error("x"));
    await expect(moveFile(W, "m1", "a", "b")).rejects.toThrow("x");
    expect(remove).not.toHaveBeenCalled();
  });

  it("renvoie false si le retrait échoue après l'ajout : le fichier est dans les deux dossiers", async () => {
    remove.mockRejectedValue(new Error("x"));
    expect(await moveFile(W, "m1", "a", "b")).toBe(false);
    expect(add).toHaveBeenCalledWith(W, "b", ["m1"]);
  });

  it("ne fait rien si source et cible sont identiques", async () => {
    expect(await moveFile(W, "m1", "a", "a")).toBe(true);
    expect(add).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });
});
