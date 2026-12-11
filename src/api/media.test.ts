import { ApiError, getJson, send } from "./http";
import { deleteMedium, getUsage, getVersions, replaceMedium, uploadMedium } from "./media";

jest.mock("./http", () => ({ ...jest.requireActual("./http"), getJson: jest.fn(), send: jest.fn() }));

const W = "https://app.example.com";
const getMock = getJson as jest.Mock;
const sendMock = send as jest.Mock;
beforeEach(() => jest.resetAllMocks());

describe("uploadMedium", () => {
  it("accepte une réponse 202 réduite à {id}, puis publie l'entrée", async () => {
    sendMock.mockResolvedValueOnce({ id: "m9" }).mockResolvedValueOnce(null);
    const file = new File(["x"], "Plan RH é.pdf", { type: "application/pdf" });
    expect(await uploadMedium(W, file)).toBe("m9");
    expect(sendMock.mock.calls).toEqual([
      [
        `${W}/api/media`,
        "POST",
        file,
        { "Content-Type": "application/pdf", "Staffbase-Media-Meta": JSON.stringify({ type: "raw", fileName: "Plan%20RH%20%C3%A9.pdf" }) },
      ],
      [`${W}/api/medialibrary/entries/m9`, "PUT"],
    ]);
  });
  it("type image / video, Content-Type par défaut", async () => {
    sendMock.mockResolvedValue({ id: "m1" });
    await uploadMedium(W, new File(["x"], "a.png", { type: "image/png" }));
    await uploadMedium(W, new File(["x"], "a.mp4", { type: "video/mp4" }));
    await uploadMedium(W, new File(["x"], "a.bin"));
    const metas = sendMock.mock.calls.filter(([u]) => u.endsWith("/api/media")).map(([, , , h]) => [h["Content-Type"], JSON.parse(h["Staffbase-Media-Meta"]).type]);
    expect(metas).toEqual([["image/png", "image"], ["video/mp4", "video"], ["application/octet-stream", "raw"]]);
  });
  it("id absent ou invalide : erreur, entries non appelé", async () => {
    sendMock.mockResolvedValueOnce({});
    await expect(uploadMedium(W, new File(["x"], "a.pdf"))).rejects.toBeInstanceOf(ApiError);
    sendMock.mockResolvedValueOnce({ id: "../x" });
    await expect(uploadMedium(W, new File(["x"], "a.pdf"))).rejects.toBeInstanceOf(ApiError);
    expect(sendMock).toHaveBeenCalledTimes(2);
  });
});

describe("replaceMedium", () => {
  it("PUT /api/media/{id} en FormData file + note", async () => {
    const file = new File(["x"], "a.pdf");
    await replaceMedium(W, "m1", file, "v2");
    const [url, method, body] = sendMock.mock.calls[0];
    expect([url, method]).toEqual([`${W}/api/media/m1`, "PUT"]);
    expect(body.get("file")).toBe(file);
    expect(body.get("note")).toBe("v2");
  });
});

describe("deleteMedium", () => {
  it("DELETE /api/media/{id}", async () => {
    await deleteMedium(W, "m1");
    expect(sendMock).toHaveBeenCalledWith(`${W}/api/media/m1`, "DELETE");
  });
  it("refuse un id invalide sans appel", async () => {
    await expect(deleteMedium(W, "../x")).rejects.toBeInstanceOf(ApiError);
    expect(sendMock).not.toHaveBeenCalled();
  });
});

describe("getUsage", () => {
  it("lit data, garde les pages sans titre, nettoie les liens, rend partialResult", async () => {
    getMock.mockResolvedValueOnce({
      data: [{ title: "Page A", link: "/pages/a" }, { title: "Page B", link: "javascript:alert(1)" }, { title: "Page C" }, { link: "/x" }],
      partialResult: false,
    });
    expect(await getUsage(W, "m1")).toEqual({
      pages: [
        { title: "Page A", link: `${W}/pages/a` },
        { title: "Page B", link: null },
        { title: "Page C", link: null },
        { title: "", link: `${W}/x` },
      ],
      partial: false,
    });
    expect(getMock).toHaveBeenCalledWith(`${W}/api/medialibrary/m1/usage`);
    getMock.mockResolvedValueOnce({ data: [], partialResult: true }).mockResolvedValueOnce({ data: [] });
    expect(await getUsage(W, "m1")).toEqual({ pages: [], partial: true });
    expect(await getUsage(W, "m1")).toEqual({ pages: [], partial: true });
  });
  it("data absent ou illisible : ApiError, plutôt qu'une liste vide", async () => {
    getMock.mockResolvedValueOnce({ partialResult: false }).mockResolvedValueOnce({ data: { title: "x" } });
    await expect(getUsage(W, "m1")).rejects.toBeInstanceOf(ApiError);
    await expect(getUsage(W, "m1")).rejects.toBeInstanceOf(ApiError);
  });
});

describe("getVersions", () => {
  it("lit entries, isCurrent seulement si true, note par défaut", async () => {
    getMock.mockResolvedValueOnce({
      entries: [
        { id: "v2", accessorId: "u1", note: "n", isCurrent: true, createdAt: "2026-12-02" },
        { id: "v1", accessorId: "u2", isOriginal: true, createdAt: "2026-12-01" },
      ],
    });
    expect(await getVersions(W, "m1")).toEqual([
      { createdAt: "2026-12-02", accessorId: "u1", note: "n", isCurrent: true },
      { createdAt: "2026-12-01", accessorId: "u2", note: "", isCurrent: false },
    ]);
    expect(getMock).toHaveBeenCalledWith(`${W}/api/media/m1/changelog`);
  });
});
