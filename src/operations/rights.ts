/** Droits d'un dossier : la liste enregistrée sur la plateforme, la même pour tous ceux qui l'ouvrent. */
import { getAccessors, getIdentity, type Accessor } from "../api/accessors";
import { listAllCollections, listCollections, updateCollection } from "../api/collections";
import { isFolderName, splitPath, startsWith, type CollectionSummary } from "../tree";
import { OperationError } from "./folders";

/** `people` : utilisateurs et groupes nommés un à un ; gardés aussi sous `all`, pour revenir à la sélection sans la refaire. */
export type Access = { mode: "all" | "selected"; people: Accessor[] };

export type Rights = { view: Access; manage: Access };

async function findFolder(webUrl: string, id: string): Promise<CollectionSummary> {
  const folder = (await listCollections(webUrl)).find((c) => c.id === id);
  if (!folder) throw new OperationError("not-found");
  return folder;
}

/** `userId` : la personne connectée. */
export async function readRights(webUrl: string, id: string): Promise<Rights & { userId: string }> {
  const [{ accessorIds, adminIds }, { userId, everyoneId }] = await Promise.all([findFolder(webUrl, id), getIdentity(webUrl)]);
  const ids = [...new Set([...accessorIds, ...adminIds])].filter((i) => i !== everyoneId);
  const people = await getAccessors(webUrl, ids);
  const access = (held: string[]): Access => ({
    mode: held.includes(everyoneId) ? "all" : "selected",
    people: people.filter((p) => held.includes(p.id)),
  });
  return { userId, view: access(accessorIds), manage: access(adminIds) };
}

export interface SaveReport {
  /** Dossiers modifiés, celui des droits compris. */
  updated: number;
  /** Sous-dossiers refusés ou en échec ; la suite continue. */
  failed: { name: string; error: unknown }[];
}

/**
 * La plateforme ajoute elle-même les gestionnaires aux lecteurs. `withSubfolders` : mêmes droits recopiés sur tous les
 * sous-dossiers, ceux que la personne ne voit pas compris si elle peut les lister ; un échec sur le dossier arrête tout.
 */
export async function saveRights(webUrl: string, id: string, { view, manage }: Rights, withSubfolders = false): Promise<SaveReport> {
  const [visible, { everyoneId }] = await Promise.all([listCollections(webUrl), getIdentity(webUrl)]);
  const folder = visible.find((c) => c.id === id);
  if (!folder) throw new OperationError("not-found");
  const ids = ({ mode, people }: Access): string[] => [...people.map((p) => p.id), ...(mode === "all" ? [everyoneId] : [])];
  const rights = { accessorIds: ids(view), adminIds: ids(manage) };
  // Noms relus juste avant : l'écriture les remplace aussi.
  await updateCollection(webUrl, id, { name: folder.name, ...rights });
  if (!withSubfolders) return { updated: 1, failed: [] };

  // Un sous-dossier caché à la personne, resté ouvert à d'autres, garderait ses fichiers lisibles : il est compris.
  const all = await listAllCollections(webUrl).catch(() => []);
  const path = splitPath(folder.name);
  const below = [...new Map([...visible, ...all].map((c) => [c.id, c])).values()].filter(
    (c) => c.id !== id && isFolderName(c.name) && splitPath(c.name).length > path.length && startsWith(splitPath(c.name), path),
  );
  const failed: SaveReport["failed"] = [];
  for (const c of below) {
    await updateCollection(webUrl, c.id, { name: c.name, ...rights }).catch((error: unknown) => failed.push({ name: c.name, error }));
  }
  return { updated: 1 + below.length - failed.length, failed };
}
