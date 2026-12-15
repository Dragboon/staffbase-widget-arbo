import { getAccessors, getIdentity, searchAccessors } from "./accessors";
import { ApiError, getJson } from "./http";

jest.mock("./http", () => ({ ...jest.requireActual("./http"), getJson: jest.fn() }));

const W = "https://app.example.com";
const getMock = getJson as jest.Mock;
beforeEach(() => jest.resetAllMocks());

describe("getIdentity", () => {
  it("lit la personne, la plateforme, les groupes et le droit d'administration, quel que soit le chemin de l'app", async () => {
    getMock.mockResolvedValueOnce({ user: { id: "moi", branchID: "plateforme" } });
    expect(await getIdentity(`${W}/intranet`)).toEqual({ userId: "moi", everyoneId: "plateforme", admin: false, groupIds: [] });
    expect(getMock).toHaveBeenCalledWith(`${W}/auth/discover`);
    getMock.mockResolvedValueOnce({ user: { id: "moi", branchID: "plateforme", groupIDs: ["g1", "a/b", 3] }, rights: ["ACCESS_ADMIN_SETTINGS"] });
    expect(await getIdentity(W)).toEqual({ userId: "moi", everyoneId: "plateforme", admin: true, groupIds: ["g1"] });
  });
  it("échoue si un identifiant est absent ou illisible", async () => {
    for (const payload of [null, {}, { user: {} }, { user: { id: "moi", branchID: "" } }, { user: { id: "moi", branchID: "a/b" } }, { user: { branchID: "p" } }]) {
      getMock.mockResolvedValueOnce(payload);
      await expect(getIdentity(W)).rejects.toBeInstanceOf(ApiError);
    }
  });
});

describe("searchAccessors", () => {
  it("cherche personnes et groupes, groupes signalés, entrées illisibles écartées", async () => {
    getMock.mockResolvedValueOnce({
      entries: [{ type: "adminUserGroup", id: "g1", title: "SNCF & co" }, { type: "user", id: "u1", title: "Ana Torres" }, { type: "user", id: "a/b", title: "X" }, { type: "user", id: "u2" }],
    });
    const { signal } = new AbortController();
    expect(await searchAccessors(`${W}/`, "a & b", signal)).toEqual([
      { id: "g1", title: "SNCF & co", group: true },
      { id: "u1", title: "Ana Torres", group: false },
    ]);
    expect(getMock).toHaveBeenCalledWith(`${W}/api/search?types=user%2CadminUserGroup&limit=25&q=a+%26+b`, { signal });
  });
});

describe("getAccessors", () => {
  it("nomme une personne par son profil, sinon un groupe, et garde un identifiant inconnu sans nom", async () => {
    getMock.mockImplementation(async (url: string) => {
      if (url === `${W}/api/profiles/public/u1`) return { id: "u1", firstName: "Ana", lastName: "Torres" };
      if (url === `${W}/api/groups/g1`) return { id: "g1", name: "Managers" };
      throw new ApiError(404, url);
    });
    expect(await getAccessors(W, ["g1", "u1", "parti"])).toEqual([
      { id: "g1", title: "Managers", group: true },
      { id: "u1", title: "Ana Torres", group: false },
      { id: "parti", title: "", group: false },
    ]);
  });
  it("échoue si la plateforme ne répond pas", async () => {
    getMock.mockRejectedValue(new TypeError("réseau"));
    await expect(getAccessors(W, ["u1"])).rejects.toBeInstanceOf(TypeError);
  });
});
