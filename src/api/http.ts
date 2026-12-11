/**
 * Appels HTTP en même origine, authentifiés par la session du lecteur
 * (`credentials: "include"`, aucun jeton d'API). Les écritures portent le jeton
 * CSRF lu sur `/auth/discover` ; périmé, la plateforme répond 403 / 40308 :
 * on le relit et on rejoue une fois, comme Studio.
 */

const CSRF_EXPIRED = 40308;

export class ApiError extends Error {
  public constructor(
    public readonly status: number,
    message: string,
    public readonly identifier: number | null = null,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

let csrfToken: string | null = null;

export const resetCsrfToken = (): void => {
  csrfToken = null;
};

/** Corps vide → null ; sinon JSON. Un corps 2xx non JSON (ex. page de connexion) est une erreur. */
const parse = async (res: Response): Promise<unknown> => {
  const text = await res.text();
  if (text === "") {
    return null;
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new ApiError(res.status, "Réponse non JSON");
  }
};

/** Chemin d'erreur : le statut prime, un corps illisible donne `identifier: null`. */
const failure = async (res: Response, url: string): Promise<ApiError> => {
  const body = (await parse(res).catch(() => null)) as { identifier?: unknown } | null;
  const identifier = typeof body?.identifier === "number" ? body.identifier : null;
  return new ApiError(res.status, `HTTP ${res.status} pour ${url}`, identifier);
};

export async function getJson(url: string, { signal }: { signal?: AbortSignal } = {}): Promise<unknown> {
  const res = await fetch(url, { credentials: "include", headers: { Accept: "application/json" }, signal });
  if (!res.ok) {
    throw await failure(res, url);
  }
  return parse(res);
}

const readCsrfToken = async (url: string): Promise<string> => {
  const discover = `${new URL(url).origin}/auth/discover`;
  const res = await fetch(discover, { credentials: "include", cache: "no-store" });
  if (!res.ok) {
    throw await failure(res, discover);
  }
  const token = ((await parse(res)) as { csrfToken?: unknown } | null)?.csrfToken;
  if (typeof token !== "string" || token === "") {
    throw new ApiError(res.status, `Jeton CSRF absent de ${discover}`);
  }
  return token;
};

export async function send(
  url: string,
  method: "POST" | "PUT" | "DELETE",
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<unknown> {
  const raw = body instanceof FormData || body instanceof Blob;
  const payload = body === undefined ? undefined : raw ? (body as BodyInit) : JSON.stringify(body);
  const json: Record<string, string> = body !== undefined && !raw ? { "Content-Type": "application/json" } : {};

  for (let attempt = 0; ; attempt++) {
    csrfToken ??= await readCsrfToken(url);
    const res = await fetch(url, {
      method,
      credentials: "include",
      headers: { Accept: "application/json", ...json, ...headers, "x-csrf-token": csrfToken },
      body: payload,
    });
    if (res.ok) {
      return parse(res);
    }
    const error = await failure(res, url);
    if (attempt > 0 || error.status !== 403 || error.identifier !== CSRF_EXPIRED) {
      throw error;
    }
    csrfToken = null;
  }
}
