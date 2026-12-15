/**
 * Routes collections de la File Management API (même origine, session du lecteur).
 * Lecture des fichiers copiée de widget-collection ; écritures : voir « Routes »
 * dans les contraintes du projet.
 */
import { ApiError, getJson, send } from "./http";
import type { CollectionSummary } from "../tree";

export interface CollectionFile {
  id: string;
  name: string;
  url: string | null;
  mimeType: string | null;
  size: number | null;
  /** Date ISO de dernière modification ou d'ajout, si fournie. */
  date: string | null;
  /** Miniature fournie par la plateforme (`thumbnail.url`), si elle existe. */
  thumbnail: string | null;
  /** `true` : entrée reçue sans id, `id` est un repli (`entry-N`) qu'aucune écriture ne doit viser. */
  synthetic?: boolean;
}

export interface CollectionResult {
  files: CollectionFile[];
  /** Entrées reçues mais dont ni le nom ni l'URL n'ont été reconnus (diagnostic). */
  unrecognized: number;
  /** Clés de la première entrée brute (diagnostic dans l'éditeur). */
  sampleKeys: string[];
}

type Json = Record<string, unknown>;

const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

/** Un identifiant ne contient que lettres, chiffres, `-` et `_` : il ne peut pas sortir du chemin prévu. */
export const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

const firstString = (sources: Json[], keys: string[]): string | null => {
  for (const source of sources) {
    for (const key of keys) {
      const value = source[key];
      if (typeof value === "string" && value.trim() !== "") {
        return value.trim();
      }
    }
  }
  return null;
};

const firstNumber = (sources: Json[], keys: string[]): number | null => {
  for (const source of sources) {
    for (const key of keys) {
      const value = source[key];
      if (typeof value === "number" && Number.isFinite(value)) {
        return value;
      }
      if (typeof value === "string" && /^\d+$/.test(value)) {
        return Number(value);
      }
    }
  }
  return null;
};

/** L'entrée elle-même, puis les objets imbriqués où se trouve souvent le fichier. */
const sourcesOf = (entry: Json): Json[] => {
  const sources: Json[] = [entry];
  for (const key of ["original", "medium", "media", "file", "asset", "entry", "resourceInfo", "metadata"]) {
    const nested = entry[key];
    if (isObject(nested)) {
      sources.push(nested);
      for (const inner of ["resourceInfo", "metadata", "asset"]) {
        if (isObject(nested[inner])) {
          sources.push(nested[inner] as Json);
        }
      }
    }
  }
  return sources;
};

/** N'accepte que des liens http(s) ou relatifs : jamais `javascript:` ni `data:`. */
export const safeUrl = (value: string | null, base: string): string | null => {
  if (!value) {
    return null;
  }
  try {
    const url = new URL(value, base);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
};

const fileNameFromUrl = (url: string | null): string | null => {
  if (!url) {
    return null;
  }
  try {
    const last = new URL(url).pathname.split("/").filter(Boolean).pop();
    return last ? decodeURIComponent(last) : null;
  } catch {
    return null;
  }
};

export function normalizeEntry(entry: unknown, index: number, base: string): CollectionFile | null {
  if (!isObject(entry)) {
    return null;
  }
  const sources = sourcesOf(entry);
  const url = safeUrl(
    firstString(sources, ["url", "downloadUrl", "downloadURL", "fileUrl", "publicUrl", "href", "src", "link"]),
    base,
  );
  const name =
    firstString(sources, ["fileName", "filename", "name", "title", "originalFileName", "originalFilename", "label"]) ??
    fileNameFromUrl(url);
  if (!name && !url) {
    return null;
  }
  const date = firstString(sources, ["updatedAt", "modifiedAt", "addedAt", "createdAt", "uploadedAt", "created"]);
  const id = firstString(sources, ["id", "mediumId", "mediaId", "_id"]);
  return {
    id: id ?? `entry-${index}`,
    ...(id ? {} : { synthetic: true }),
    name: name ?? "Fichier",
    url,
    mimeType: firstString(sources, ["mimeType", "mimetype", "contentType", "type", "format"]),
    size: firstNumber(sources, ["size", "fileSize", "sizeInBytes", "bytes", "contentLength"]),
    date: date && !Number.isNaN(Date.parse(date)) ? date : null,
    thumbnail: isObject(entry.thumbnail) ? safeUrl(firstString([entry.thumbnail], ["url"]), base) : null,
  };
}

/** Liste des entrées : tableau direct, ou sous `data` / `entries` / `items` / `content` / `results`. */
export function entriesOf(payload: unknown): unknown[] {
  if (Array.isArray(payload)) {
    return payload;
  }
  if (isObject(payload)) {
    for (const key of ["data", "entries", "items", "content", "results"]) {
      const value = payload[key];
      if (Array.isArray(value)) {
        return value;
      }
      if (isObject(value)) {
        const nested = entriesOf(value);
        if (nested.length > 0) {
          return nested;
        }
      }
    }
  }
  return [];
}

export function normalizeEntries(payload: unknown, base: string): CollectionResult {
  const raw = entriesOf(payload);
  const files: CollectionFile[] = [];
  raw.forEach((entry, index) => {
    const file = normalizeEntry(entry, index, base);
    if (file) {
      files.push(file);
    }
  });
  return {
    files,
    unrecognized: raw.length - files.length,
    sampleKeys: isObject(raw[0]) ? Object.keys(raw[0]) : [],
  };
}

export interface FetchOptions {
  signal?: AbortSignal;
}

const apiRoot = (webUrl: string): string => `${webUrl.replace(/\/+$/, "")}/api/medialibrary/collections`;

/** Un identifiant hors ID_PATTERN ne part jamais dans une URL : erreur sans appel. */
export const assertId = (id: string): string => {
  if (!ID_PATTERN.test(id)) {
    throw new ApiError(400, `Identifiant invalide : ${id}`);
  }
  return id;
};

const collectionUrl = (webUrl: string, id: string): string => `${apiRoot(webUrl)}/${assertId(id)}`;

/** Taille de page maximale acceptée par l'API (10 par défaut). */
const PAGE_SIZE = 500;
/** Plafond contre un curseur qui ne finirait jamais ; vaut aussi pour listCollections. */
// shortcut: au-delà de 10 000 fichiers d'une collection, ou de 10 000 collections, la liste est tronquée sans avertissement (et les contrôles « existe déjà » sont incomplets), à revoir si un client en approche
const MAX_PAGES = 20;

/** Tous les fichiers de la collection : pages suivies par `cursor` jusqu'à ce qu'il soit absent. */
export async function getCollectionFiles(
  webUrl: string,
  collectionId: string,
  options: FetchOptions = {},
): Promise<CollectionResult> {
  const url = `${collectionUrl(webUrl, collectionId)}/entries`;
  const entries: unknown[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const query = new URLSearchParams({ limit: String(PAGE_SIZE) });
    if (cursor) {
      query.set("cursor", cursor);
    }
    const payload = await getJson(`${url}?${query}`, options);
    const batch = entriesOf(payload);
    entries.push(...batch);
    cursor = isObject(payload) && typeof payload.cursor === "string" && payload.cursor !== "" ? payload.cursor : null;
    if (!cursor || batch.length === 0) {
      break;
    }
  }
  return normalizeEntries(entries, webUrl);
}


const stringArray = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

// Droits absents : entrée écartée, sinon un renommage les réécrirait vides.
const toSummary = (raw: unknown): CollectionSummary | null =>
  isObject(raw) && typeof raw.id === "string" && typeof raw.name === "string" && Array.isArray(raw.accessorIds) && Array.isArray(raw.adminIds)
    ? {
        id: raw.id,
        name: raw.name,
        accessorIds: stringArray(raw.accessorIds),
        adminIds: stringArray(raw.adminIds),
        mediumCount: typeof raw.mediumCount === "number" ? raw.mediumCount : 0,
      }
    : null;

const requireSummary = (raw: unknown): CollectionSummary => {
  const summary = toSummary(raw);
  if (!summary) {
    throw new ApiError(502, "Réponse de collection illisible");
  }
  return summary;
};

/** Pages de 500 triées par nom, suivies par `cursor`. */
async function readCollections(url: string, options: FetchOptions): Promise<CollectionSummary[]> {
  const result: CollectionSummary[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const query = new URLSearchParams({ limit: String(PAGE_SIZE), sortBy: "collectionNameAsc" });
    if (cursor) {
      query.set("cursor", cursor);
    }
    const payload = await getJson(`${url}?${query}`, options);
    const entries = isObject(payload) && Array.isArray(payload.entries) ? payload.entries : [];
    for (const entry of entries) {
      const summary = toSummary(entry);
      if (summary) {
        result.push(summary);
      }
    }
    cursor = isObject(payload) && typeof payload.cursor === "string" && payload.cursor !== "" ? payload.cursor : null;
    if (!cursor) {
      break;
    }
  }
  return result;
}

/** Collections visibles par le lecteur. */
export const listCollections = (webUrl: string, options: FetchOptions = {}): Promise<CollectionSummary[]> => readCollections(apiRoot(webUrl), options);

/** Toutes les collections, comme « Toutes les collections » dans Studio : même celles que la personne ne peut pas voir. */
export const listAllCollections = (webUrl: string, options: FetchOptions = {}): Promise<CollectionSummary[]> => readCollections(`${apiRoot(webUrl)}/all`, options);

export async function canManageFiles(webUrl: string): Promise<boolean> {
  try {
    const payload = await getJson(`${webUrl.replace(/\/+$/, "")}/api/medialibrary/discover`);
    return isObject(payload) && Array.isArray(payload.discoverRights) && payload.discoverRights.includes("ACCESS_FILE_MANAGER");
  } catch {
    return false;
  }
}

export interface CollectionInput {
  name: string;
  accessorIds: string[];
  adminIds: string[];
}

const bodyOf = ({ name, accessorIds, adminIds }: CollectionInput): CollectionInput => ({ name, accessorIds, adminIds });

export const createCollection = async (webUrl: string, input: CollectionInput): Promise<CollectionSummary> =>
  requireSummary(await send(apiRoot(webUrl), "POST", bodyOf(input)));

export const updateCollection = async (webUrl: string, id: string, input: CollectionInput): Promise<CollectionSummary> =>
  requireSummary(await send(collectionUrl(webUrl, id), "PUT", bodyOf(input)));

export async function deleteCollection(webUrl: string, id: string): Promise<void> {
  await send(collectionUrl(webUrl, id), "DELETE");
}

export async function addEntries(webUrl: string, id: string, mediumIds: string[]): Promise<void> {
  const url = `${collectionUrl(webUrl, id)}/entries`;
  mediumIds.forEach(assertId);
  await send(url, "POST", { entries: mediumIds });
}

export async function removeEntries(webUrl: string, id: string, mediumIds: string[]): Promise<void> {
  const url = `${collectionUrl(webUrl, id)}/entries/delete`;
  mediumIds.forEach(assertId);
  await send(url, "POST", { entries: mediumIds });
}
