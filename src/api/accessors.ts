/** Utilisateurs et groupes qui portent les droits des dossiers, cherchés et nommés par les mêmes routes que Studio. */
import { assertId, ID_PATTERN } from "./collections";
import { ApiError, getJson } from "./http";

export interface Accessor {
  id: string;
  /** Vide : utilisateur ou groupe que la plateforme ne nomme plus. */
  title: string;
  group: boolean;
}

export interface Identity {
  /** La personne connectée. */
  userId: string;
  /** La plateforme : dans les droits d'un dossier, « Tous les utilisateurs ». */
  everyoneId: string;
  /** Droit `ACCESS_ADMIN_SETTINGS` : Studio laisse gérer toutes les collections. */
  admin: boolean;
  /** Groupes de la personne. */
  groupIds: string[];
}

type Json = Record<string, unknown>;

const api = (webUrl: string): string => `${webUrl.replace(/\/+$/, "")}/api`;

const isId = (v: unknown): v is string => typeof v === "string" && ID_PATTERN.test(v);

export async function getIdentity(webUrl: string): Promise<Identity> {
  const payload = (await getJson(`${new URL(webUrl).origin}/auth/discover`)) as { user?: Json; rights?: unknown } | null;
  const { id, branchID, groupIDs } = payload?.user ?? {};
  if (!isId(id) || !isId(branchID)) {
    throw new ApiError(502, "Utilisateur ou plateforme absent de /auth/discover");
  }
  return {
    userId: id,
    everyoneId: branchID,
    admin: Array.isArray(payload?.rights) && payload.rights.includes("ACCESS_ADMIN_SETTINGS"),
    groupIds: Array.isArray(groupIDs) ? groupIDs.filter(isId) : [],
  };
}

/** Les 25 premiers utilisateurs et groupes dont le nom répond à `query`. */
export async function searchAccessors(webUrl: string, query: string, signal: AbortSignal): Promise<Accessor[]> {
  const params = new URLSearchParams({ types: "user,adminUserGroup", limit: "25", q: query });
  const payload = (await getJson(`${api(webUrl)}/search?${params}`, { signal })) as { entries?: unknown } | null;
  const entries = (Array.isArray(payload?.entries) ? payload.entries : []) as (Json | null)[];
  return entries.flatMap((e) => (isId(e?.id) && typeof e.title === "string" ? [{ id: e.id, title: e.title, group: e.type === "adminUserGroup" }] : []));
}

/** Les droits d'un dossier ne disent pas si un identifiant est un utilisateur ou un groupe : les deux routes sont essayées. */
export async function getAccessors(webUrl: string, ids: string[]): Promise<Accessor[]> {
  const read = (path: string): Promise<Json | null> =>
    getJson(`${api(webUrl)}${path}`).then(
      (payload) => payload as Json | null,
      (error: unknown) => {
        if (error instanceof ApiError) {
          return null;
        }
        throw error;
      },
    );
  return Promise.all(
    ids.map(async (id) => {
      const user = await read(`/profiles/public/${assertId(id)}`);
      if (user) {
        return { id, title: [user.firstName, user.lastName].filter(Boolean).join(" "), group: false };
      }
      const group = await read(`/groups/${id}`);
      return { id, title: typeof group?.name === "string" ? group.name : "", group: group !== null };
    }),
  );
}
