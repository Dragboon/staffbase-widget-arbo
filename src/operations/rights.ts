/** Droits d'un dossier : la liste enregistrée sur la plateforme, la même pour tous ceux qui l'ouvrent. */
import { getAccessors, getIdentity, type Accessor } from "../api/accessors";
import { listCollections, updateCollection } from "../api/collections";
import type { CollectionSummary } from "../tree";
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

/** La plateforme ajoute elle-même les gestionnaires aux lecteurs. */
export async function saveRights(webUrl: string, id: string, { view, manage }: Rights): Promise<void> {
  // Nom relu juste avant : l'écriture le remplace aussi.
  const [{ name }, { everyoneId }] = await Promise.all([findFolder(webUrl, id), getIdentity(webUrl)]);
  const ids = ({ mode, people }: Access): string[] => [...people.map((p) => p.id), ...(mode === "all" ? [everyoneId] : [])];
  await updateCollection(webUrl, id, { name, accessorIds: ids(view), adminIds: ids(manage) });
}
