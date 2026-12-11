import { ApiError, getJson, resetCsrfToken, send } from "./http";

const res = (status: number, body?: unknown) => ({
  ok: status >= 200 && status < 300,
  status,
  text: () => Promise.resolve(body === undefined ? "" : JSON.stringify(body)),
});

/** fetch qui renvoie les réponses données, une par appel, dans l'ordre. */
const mockFetch = (...responses: ReturnType<typeof res>[]): jest.Mock => {
  const mock = jest.fn();
  responses.forEach((r) => mock.mockResolvedValueOnce(r));
  global.fetch = mock as unknown as typeof fetch;
  return mock;
};

const URL_PUT = "https://app.example.com/api/medialibrary/collections/abc";
const headersOf = (mock: jest.Mock, call: number) => mock.mock.calls[call][1].headers as Record<string, string>;

beforeEach(() => resetCsrfToken());

describe("send", () => {
  it("envoie x-csrf-token lu sur /auth/discover", async () => {
    const f = mockFetch(res(200, { csrfToken: "tok1" }), res(200, { ok: true }));
    await expect(send(URL_PUT, "PUT", { name: "x" })).resolves.toEqual({ ok: true });
    expect(f.mock.calls[0][0]).toBe("https://app.example.com/auth/discover");
    expect(f.mock.calls[0][1]).toMatchObject({ cache: "no-store", credentials: "include" });
    expect(f.mock.calls[1][1].method).toBe("PUT");
    expect(f.mock.calls[1][1].credentials).toBe("include");
    expect(headersOf(f, 1)["x-csrf-token"]).toBe("tok1");
    expect(headersOf(f, 1)["Content-Type"]).toBe("application/json");
    expect(f.mock.calls[1][1].body).toBe('{"name":"x"}');
  });

  it("réutilise le jeton", async () => {
    const f = mockFetch(res(200, { csrfToken: "tok1" }), res(204), res(204));
    await send(URL_PUT, "PUT", {});
    await send(URL_PUT, "DELETE");
    expect(f.mock.calls.filter(([u]) => String(u).endsWith("/auth/discover"))).toHaveLength(1);
  });

  it("renvoie null sur une réponse vide et n'envoie aucun corps pour DELETE", async () => {
    const f = mockFetch(res(200, { csrfToken: "tok1" }), res(204));
    await expect(send(URL_PUT, "DELETE")).resolves.toBeNull();
    expect(f.mock.calls[1][1].body).toBeUndefined();
  });

  it("envoie FormData et Blob tels quels, sans Content-Type par défaut", async () => {
    const form = new FormData();
    const blob = new Blob(["a"]);
    const f = mockFetch(res(200, { csrfToken: "t" }), res(204), res(204));
    await send(URL_PUT, "PUT", form);
    await send(URL_PUT, "POST", blob, { "Content-Type": "image/png" });
    expect(f.mock.calls[1][1].body).toBe(form);
    expect(headersOf(f, 1)["Content-Type"]).toBeUndefined();
    expect(f.mock.calls[2][1].body).toBe(blob);
    expect(headersOf(f, 2)["Content-Type"]).toBe("image/png");
    expect(headersOf(f, 2)["x-csrf-token"]).toBe("t");
  });

  it("relit le jeton une fois sur 403/40308", async () => {
    const f = mockFetch(
      res(200, { csrfToken: "tok1" }),
      res(403, { identifier: 40308 }),
      res(200, { csrfToken: "tok2" }),
      res(200, { done: true }),
    );
    await expect(send(URL_PUT, "PUT", {})).resolves.toEqual({ done: true });
    expect(f).toHaveBeenCalledTimes(4);
    expect(headersOf(f, 3)["x-csrf-token"]).toBe("tok2");
  });

  it("abandonne après une nouvelle tentative", async () => {
    const f = mockFetch(
      res(200, { csrfToken: "tok1" }),
      res(403, { identifier: 40308 }),
      res(200, { csrfToken: "tok2" }),
      res(403, { identifier: 40308 }),
    );
    await expect(send(URL_PUT, "PUT", {})).rejects.toMatchObject({ status: 403, identifier: 40308 });
    expect(f).toHaveBeenCalledTimes(4);
  });

  it("ne rejoue pas un autre 403", async () => {
    const f = mockFetch(res(200, { csrfToken: "tok1" }), res(403, { identifier: 40301 }));
    const error = await send(URL_PUT, "PUT", {}).catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 403, identifier: 40301 });
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("n'envoie pas l'écriture sans jeton", async () => {
    const f = mockFetch(res(401), res(200, {}));
    await expect(send(URL_PUT, "PUT", {})).rejects.toMatchObject({ status: 401 });
    expect(f).toHaveBeenCalledTimes(1);
    resetCsrfToken();
    const g = mockFetch(res(200, { nope: 1 }));
    await expect(send(URL_PUT, "PUT", {})).rejects.toBeInstanceOf(ApiError);
    expect(g).toHaveBeenCalledTimes(1);
  });

  it("tolère un corps d'erreur qui n'est pas du JSON", async () => {
    mockFetch(res(200, { csrfToken: "t" }), { ok: false, status: 502, text: () => Promise.resolve("<html>") } as never);
    await expect(send(URL_PUT, "PUT", {})).rejects.toMatchObject({ status: 502, identifier: null });
  });
});

describe("send, réponse non JSON", () => {
  it("rejette un succès dont le corps n'est pas du JSON", async () => {
    mockFetch(res(200, { csrfToken: "t" }), { ok: true, status: 200, text: () => Promise.resolve("<html>") } as never);
    await expect(send(URL_PUT, "PUT", {})).rejects.toMatchObject({ name: "ApiError", status: 200 });
  });
});

describe("getJson", () => {
  it("lit le JSON avec les cookies et le signal", async () => {
    const f = mockFetch(res(200, { a: 1 }));
    const { signal } = new AbortController();
    await expect(getJson(URL_PUT, { signal })).resolves.toEqual({ a: 1 });
    expect(f.mock.calls[0][1]).toMatchObject({ credentials: "include", signal });
    expect(f.mock.calls[0][1].headers["x-csrf-token"]).toBeUndefined();
  });

  it("rejette une réponse 200 qui n'est pas du JSON", async () => {
    mockFetch({ ok: true, status: 200, text: () => Promise.resolve("<html>login</html>") } as never);
    await expect(getJson(URL_PUT)).rejects.toMatchObject({ name: "ApiError", status: 200 });
  });

  it("lève une ApiError de status 404", async () => {
    mockFetch(res(404));
    await expect(getJson(URL_PUT)).rejects.toMatchObject({ name: "ApiError", status: 404 });
  });
});
