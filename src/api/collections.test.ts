import { ApiError, getJson, send } from "./http";
import {
  addEntries, canManageFiles, createCollection, deleteCollection, entriesOf, getCollectionFiles, listAllCollections, listCollections,
  normalizeEntries, normalizeEntry, removeEntries, safeUrl, updateCollection,
} from "./collections";

jest.mock("./http", () => ({ ...jest.requireActual("./http"), getJson: jest.fn(), send: jest.fn() }));

const BASE = "https://app.example.com";
const W = BASE;
const getMock = getJson as jest.Mock;
const sendMock = send as jest.Mock;
beforeEach(() => jest.resetAllMocks());

/** Fichier au format MediaLibraryEntryDto de la spec OpenAPI « File Management API ». */
const specEntry = (id: string, fileName: string) => ({
  id,
  created: "2026-11-02T09:00:00Z",
  createdBy: { id: "630629596ae70e075a76db43", firstName: "Jerry", lastName: "Johnson" },
  mimeType: "application/pdf",
  type: "pdf",
  fileName,
  fileExtension: "pdf",
  referenceCount: 0,
  original: { size: 3956, url: `/api/media/secure/external/v2/raw/upload/${id}.pdf` },
  thumbnail: { url: `/api/media/thumb/${id}.jpg`, width: 10, height: 10 },
});

describe("safeUrl", () => {
  it("keeps http(s) and resolves relative URLs", () => {
    expect(safeUrl("/api/media/x.pdf", BASE)).toBe("https://app.example.com/api/media/x.pdf");
  });
  it("drops javascript: and data: URLs", () => {
    expect(safeUrl("javascript:alert(1)", BASE)).toBeNull();
    expect(safeUrl("data:text/html,x", BASE)).toBeNull();
  });
});

describe("entriesOf", () => {
  it("reads arrays at the root or under common keys", () => {
    expect(entriesOf([1, 2])).toHaveLength(2);
    expect(entriesOf({ data: [1] })).toHaveLength(1);
    expect(entriesOf({ entries: [1, 2, 3] })).toHaveLength(3);
    expect(entriesOf({ data: { items: [1] } })).toHaveLength(1);
    expect(entriesOf({ total: 0 })).toHaveLength(0);
  });
});

describe("normalizeEntry", () => {
  it("reads the documented format: URL and size in original, date in created", () => {
    expect(normalizeEntry(specEntry("665ee36c", "Note.pdf"), 0, BASE)).toEqual({
      id: "665ee36c",
      name: "Note.pdf",
      url: "https://app.example.com/api/media/secure/external/v2/raw/upload/665ee36c.pdf",
      mimeType: "application/pdf",
      size: 3956,
      date: "2026-11-02T09:00:00Z",
      thumbnail: "https://app.example.com/api/media/thumb/665ee36c.jpg",
    });
  });
  it("reads flat entries", () => {
    expect(
      normalizeEntry({ id: "1", fileName: "Rapport.pdf", url: "https://cdn.example.com/r.pdf", mimeType: "application/pdf", size: 2048 }, 0, BASE),
    ).toEqual({ id: "1", name: "Rapport.pdf", url: "https://cdn.example.com/r.pdf", mimeType: "application/pdf", size: 2048, date: null, thumbnail: null });
  });
  it("reads files nested in medium / resourceInfo", () => {
    const file = normalizeEntry(
      { id: "e1", addedAt: "2026-12-01T10:00:00Z", medium: { fileName: "a.docx", resourceInfo: { url: "/m/a.docx", size: "10" } } },
      0,
      BASE,
    );
    expect(file).toMatchObject({ name: "a.docx", url: "https://app.example.com/m/a.docx", size: 10, date: "2026-12-01T10:00:00Z" });
  });
  it("derives the name from the URL when missing", () => {
    expect(normalizeEntry({ url: "https://cdn.example.com/dir/Note%20de%20service.pdf" }, 3, BASE)).toMatchObject({
      id: "entry-3",
      synthetic: true,
      name: "Note de service.pdf",
    });
  });
  it("ignores entries with neither name nor URL", () => {
    expect(normalizeEntry({ id: "x" }, 0, BASE)).toBeNull();
    expect(normalizeEntry("nope", 0, BASE)).toBeNull();
  });
});

describe("normalizeEntries", () => {
  it("counts unrecognized entries and reports their keys", () => {
    const result = normalizeEntries({ data: [{ foo: 1 }, { name: "ok.pdf" }] }, BASE);
    expect(result.files).toHaveLength(1);
    expect(result.unrecognized).toBe(1);
    expect(result.sampleKeys).toEqual(["foo"]);
  });
});


const col = (id: string, name: string) => ({ id, name, accessorIds: ["u1"], adminIds: ["u2"], mediumCount: 3, extra: "x" });

describe("getCollectionFiles", () => {
  it("asks for the largest page and follows the cursor until there is none", async () => {
    getMock
      .mockResolvedValueOnce({ entries: [specEntry("a1", "A.pdf")], cursor: "NjYz__dHJ1ZQ==", total: 2, limit: 1 })
      .mockResolvedValueOnce({ entries: [specEntry("b2", "B.pdf")], cursor: null, total: 2, limit: 1 });
    const result = await getCollectionFiles(BASE, "col1");
    expect(result.files.map((f) => f.name)).toEqual(["A.pdf", "B.pdf"]);
    expect(getMock.mock.calls.map(([url]) => url)).toEqual([
      "https://app.example.com/api/medialibrary/collections/col1/entries?limit=500",
      "https://app.example.com/api/medialibrary/collections/col1/entries?limit=500&cursor=NjYz__dHJ1ZQ%3D%3D",
    ]);
  });
  it("stops on an empty page even if a cursor is returned", async () => {
    getMock.mockResolvedValueOnce({ entries: [specEntry("a1", "A.pdf")], cursor: "c1" }).mockResolvedValueOnce({ entries: [], cursor: "c2" });
    expect((await getCollectionFiles(BASE, "col1")).files).toHaveLength(1);
    expect(getMock).toHaveBeenCalledTimes(2);
  });
});

describe("listCollections", () => {
  it("suit le curseur", async () => {
    getMock
      .mockResolvedValueOnce({ entries: [col("c1", "/A"), col("c2", "/B")], cursor: "cur/1" })
      .mockResolvedValueOnce({ entries: [col("c3", "/C")], cursor: null });
    const result = await listCollections(W);
    expect(result).toEqual([
      { id: "c1", name: "/A", accessorIds: ["u1"], adminIds: ["u2"], mediumCount: 3 },
      { id: "c2", name: "/B", accessorIds: ["u1"], adminIds: ["u2"], mediumCount: 3 },
      { id: "c3", name: "/C", accessorIds: ["u1"], adminIds: ["u2"], mediumCount: 3 },
    ]);
    expect(getMock.mock.calls.map(([u]) => u)).toEqual([
      `${W}/api/medialibrary/collections?limit=500&sortBy=collectionNameAsc`,
      `${W}/api/medialibrary/collections?limit=500&sortBy=collectionNameAsc&cursor=cur%2F1`,
    ]);
  });
  it("saute les entrées sans id, nom ou tableaux de droits (un PUT les réécrirait vides), mediumCount 0 par défaut", async () => {
    getMock.mockResolvedValueOnce({
      entries: [
        { id: "c1", accessorIds: [], adminIds: [] },
        { name: "x", accessorIds: [], adminIds: [] },
        { id: "c3", name: "/S", adminIds: ["u2"] },
        { id: "c4", name: "/T", accessorIds: ["u1"], adminIds: null },
        { id: "c2", name: "/N", accessorIds: ["u1", 7], adminIds: [] },
      ],
      cursor: "",
    });
    expect(await listCollections(W)).toEqual([{ id: "c2", name: "/N", accessorIds: ["u1"], adminIds: [], mediumCount: 0 }]);
  });
  it("listAllCollections lit aussi celles que la personne ne peut pas voir", async () => {
    getMock.mockResolvedValueOnce({ entries: [col("c1", "/A")] });
    expect((await listAllCollections(W)).map((c) => c.id)).toEqual(["c1"]);
    expect(getMock).toHaveBeenCalledWith(`${W}/api/medialibrary/collections/all?limit=500&sortBy=collectionNameAsc`, {});
  });
  it("s'arrête après 20 pages", async () => {
    getMock.mockResolvedValue({ entries: [], cursor: "again" });
    await listCollections(W);
    expect(getMock).toHaveBeenCalledTimes(20);
  });
});

describe("canManageFiles", () => {
  it("lit discoverRights", async () => {
    getMock.mockResolvedValueOnce({ discoverRights: ["X", "ACCESS_FILE_MANAGER"] });
    expect(await canManageFiles(W)).toBe(true);
    expect(getMock).toHaveBeenCalledWith(`${W}/api/medialibrary/discover`);
    getMock.mockResolvedValueOnce({ discoverRights: ["X"] });
    expect(await canManageFiles(W)).toBe(false);
  });
  it("renvoie false en cas d'erreur", async () => {
    getMock.mockRejectedValueOnce(new ApiError(403, "no"));
    expect(await canManageFiles(W)).toBe(false);
  });
});

describe("écritures", () => {
  const input = { name: "/RH", accessorIds: ["u1"], adminIds: ["u2"] };
  it("createCollection", async () => {
    sendMock.mockResolvedValueOnce(col("c9", "/RH"));
    expect((await createCollection(W, input)).id).toBe("c9");
    expect(sendMock).toHaveBeenCalledWith(`${W}/api/medialibrary/collections`, "POST", input);
  });
  it("updateCollection", async () => {
    sendMock.mockResolvedValueOnce(col("c1", "/RH"));
    expect((await updateCollection(W, "c1", input)).name).toBe("/RH");
    expect(sendMock).toHaveBeenCalledWith(`${W}/api/medialibrary/collections/c1`, "PUT", input);
  });
  it("deleteCollection", async () => {
    await deleteCollection(W, "c1");
    expect(sendMock).toHaveBeenCalledWith(`${W}/api/medialibrary/collections/c1`, "DELETE");
  });
  it("addEntries", async () => {
    await addEntries(W, "c1", ["m1", "m2"]);
    expect(sendMock).toHaveBeenCalledWith(`${W}/api/medialibrary/collections/c1/entries`, "POST", { entries: ["m1", "m2"] });
  });
  it("removeEntries", async () => {
    await removeEntries(W, "c1", ["m1"]);
    expect(sendMock).toHaveBeenCalledWith(`${W}/api/medialibrary/collections/c1/entries/delete`, "POST", { entries: ["m1"] });
  });
  it("refuse un identifiant hors ID_PATTERN sans appel", async () => {
    await expect(deleteCollection(W, "../users")).rejects.toBeInstanceOf(ApiError);
    await expect(addEntries(W, "c1", ["../x"])).rejects.toBeInstanceOf(ApiError);
    await expect(getCollectionFiles(W, "a/b")).rejects.toBeInstanceOf(ApiError);
    expect(sendMock).not.toHaveBeenCalled();
    expect(getMock).not.toHaveBeenCalled();
  });
});
