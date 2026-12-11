/** Routes fichiers (médias) de la File Management API : dépôt, version, suppression, usages, historique. */
import { assertId, safeUrl } from "./collections";
import { ApiError, getJson, send } from "./http";

const root = (webUrl: string): string => webUrl.replace(/\/+$/, "");

const metaType = (mime: string): "image" | "video" | "raw" =>
  mime.startsWith("image/") ? "image" : mime.startsWith("video/") ? "video" : "raw";

/** Dépose le fichier (200 objet complet, ou 202 `{id}` seul), le rend visible, renvoie son id. */
export async function uploadMedium(webUrl: string, file: File): Promise<string> {
  const created = await send(`${root(webUrl)}/api/media`, "POST", file, {
    "Content-Type": file.type || "application/octet-stream",
    "Staffbase-Media-Meta": JSON.stringify({ type: metaType(file.type), fileName: encodeURIComponent(file.name) }),
  });
  const id = (created as { id?: unknown } | null)?.id;
  if (typeof id !== "string") {
    throw new ApiError(502, "Identifiant du fichier absent de la réponse");
  }
  await send(`${root(webUrl)}/api/medialibrary/entries/${assertId(id)}`, "PUT");
  return id;
}

export async function replaceMedium(webUrl: string, id: string, file: File, note: string): Promise<void> {
  const url = `${root(webUrl)}/api/media/${assertId(id)}`;
  const form = new FormData();
  form.append("file", file);
  form.append("note", note);
  await send(url, "PUT", form);
}

export async function deleteMedium(webUrl: string, id: string): Promise<void> {
  await send(`${root(webUrl)}/api/media/${assertId(id)}`, "DELETE");
}

export interface Usage {
  title: string;
  link: string | null;
}

const list = (payload: unknown, key: string): Record<string, unknown>[] => {
  const value = (payload as Record<string, unknown> | null)?.[key];
  return Array.isArray(value) ? value.filter((e): e is Record<string, unknown> => typeof e === "object" && e !== null) : [];
};

/** Pages qui utilisent le fichier, lues avant une suppression définitive : rien n'est écarté, une réponse illisible lève. */
export async function getUsage(webUrl: string, id: string): Promise<{ pages: Usage[]; partial: boolean }> {
  const payload = (await getJson(`${root(webUrl)}/api/medialibrary/${assertId(id)}/usage`)) as Record<string, unknown> | null;
  if (!Array.isArray(payload?.data)) {
    throw new ApiError(502, "Usages du fichier illisibles");
  }
  return {
    pages: payload.data.map((entry: unknown) => {
      const e = (entry ?? {}) as Record<string, unknown>;
      return { title: typeof e.title === "string" ? e.title : "", link: safeUrl(typeof e.link === "string" ? e.link : null, webUrl) };
    }),
    // Indication absente : la liste est traitée comme incomplète.
    partial: payload.partialResult !== false,
  };
}

export interface Version {
  createdAt: string;
  accessorId: string;
  note: string;
  isCurrent: boolean;
}

export async function getVersions(webUrl: string, id: string): Promise<Version[]> {
  const payload = await getJson(`${root(webUrl)}/api/media/${assertId(id)}/changelog`);
  return list(payload, "entries").map((e) => ({
    createdAt: typeof e.createdAt === "string" ? e.createdAt : "",
    accessorId: typeof e.accessorId === "string" ? e.accessorId : "",
    note: typeof e.note === "string" ? e.note : "",
    isCurrent: e.isCurrent === true,
  }));
}
