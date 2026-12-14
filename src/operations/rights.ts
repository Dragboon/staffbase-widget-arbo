/** Droits d'un dossier, lus et écrits comme la fenêtre « Partager la collection » de Studio. */
import { getAccessors, getIdentity, type Accessor } from "../api/accessors";
import { listCollections, updateCollection } from "../api/collections";
import type { CollectionSummary } from "../tree";
import { OperationError } from "./folders";

/** `none` : seule la personne qui règle les droits, qui garde toujours les siens ; `people` ne compte que pour `selected`. */
export type Access = { mode: "none" | "all" | "selected"; people: Accessor[] };

export type Rights = { view: Access; manage: Access };

async function findFolder(webUrl: string, id: string): Promise<CollectionSummary> {
  const folder = (await listCollections(webUrl)).find((c) => c.id === id);
  if (!folder) throw new OperationError("not-found");
  return folder;
}

export async function readRights(webUrl: string, id: string): Promise<Rights> {
  const [{ accessorIds, adminIds }, { userId, everyoneId }] = await Promise.all([findFolder(webUrl, id), getIdentity(webUrl)]);
  const ids = [...new Set([...accessorIds, ...adminIds])].filter((i) => i !== userId && i !== everyoneId);
  const people = await getAccessors(webUrl, ids);
  const access = (held: string[]): Access => {
    const others = people.filter((p) => held.includes(p.id));
    return { mode: held.includes(everyoneId) ? "all" : others.length > 0 ? "selected" : "none", people: others };
  };
  return { view: access(accessorIds), manage: access(adminIds) };
}

/** La plateforme ajoute elle-même les gestionnaires aux lecteurs. */
export async function saveRights(webUrl: string, id: string, { view, manage }: Rights): Promise<void> {
  // Nom relu juste avant : l'écriture le remplace aussi.
  const [{ name }, { userId, everyoneId }] = await Promise.all([findFolder(webUrl, id), getIdentity(webUrl)]);
  const ids = ({ mode, people }: Access): string[] => [
    ...new Set([userId, ...(mode === "all" ? [everyoneId] : mode === "selected" ? people.map((p) => p.id) : [])]),
  ];
  await updateCollection(webUrl, id, { name, accessorIds: ids(view), adminIds: ids(manage) });
}
