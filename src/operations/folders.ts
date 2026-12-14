import { getIdentity } from "../api/accessors";
import { createCollection, deleteCollection, getCollectionFiles, listAllCollections, listCollections, updateCollection } from "../api/collections";
import {
  buildTree,
  findNode,
  isFolderName,
  joinPath,
  MAX_NAME_LENGTH,
  planRename,
  validateFolderName,
  type CollectionSummary,
  type FolderNameError,
  type FolderNode,
  type FolderTree,
} from "../tree";

export type OperationReason = "exists" | "into-itself" | "not-found" | "not-empty" | "invalid-name" | "hidden";

export class OperationError extends Error {
  public constructor(
    public readonly reason: OperationReason,
    public readonly detail?: FolderNameError,
  ) {
    super(reason);
    this.name = "OperationError";
  }
}

/** Crée le dossier `path`. Les droits ne sont pas hérités côté plateforme : on copie ceux de `source` ; à la racine, tous peuvent le lire. */
async function createWithRights(webUrl: string, path: string[], source: CollectionSummary | null): Promise<CollectionSummary> {
  // Sous un parent sans collection visible, peut-être restreint, le dossier reste réservé à son créateur.
  const readers = path.length === 1 ? [(await getIdentity(webUrl)).everyoneId] : [];
  return createCollection(webUrl, {
    name: joinPath(path),
    accessorIds: source?.accessorIds ?? readers,
    adminIds: source?.adminIds ?? [],
  });
}

/**
 * Le dossier `node` tel qu'il est sur la plateforme, sous son nom actuel s'il a été renommé depuis l'affichage.
 * S'il manque (supprimé dans Studio, ou renommé en laissant ses sous-dossiers), il est recréé, vide, à son chemin, avec
 * ses parents manquants. Renommer ou déplacer depuis le widget emporte les sous-dossiers : rien ne manque alors.
 */
export async function ensureFolder(webUrl: string, { path, collection }: FolderNode): Promise<{ folder: CollectionSummary; restored: boolean }> {
  const visible = await listCollections(webUrl);
  const present = visible.find((c) => c.id === collection?.id && isFolderName(c.name)) ?? findNode(buildTree(visible, []), path)?.collection;
  if (present) return { folder: present, restored: false };

  // Un dossier que la personne ne peut pas voir ne manque pas : le recréer ferait un doublon.
  const all = buildTree([...visible, ...(await listAllCollections(webUrl))], []);
  if (findNode(all, path)?.collection) throw new OperationError("hidden");
  const parent = path.slice(0, -1);
  let source: CollectionSummary | null = null;
  for (let n = 1; n <= parent.length; n++) {
    source = findNode(all, path.slice(0, n))?.collection ?? (await createWithRights(webUrl, path.slice(0, n), source));
  }
  return { folder: await createWithRights(webUrl, path, source), restored: true };
}

export async function createFolder(
  webUrl: string,
  tree: FolderTree,
  parent: FolderNode,
  name: string,
): Promise<CollectionSummary> {
  const trimmed = name.trim();
  const error = validateFolderName(trimmed, parent.path);
  if (error) throw new OperationError("invalid-name", error);
  const target = [...parent.path, trimmed];
  if (findNode(tree, target)?.collection) throw new OperationError("exists");

  // Les droits viennent de l'ancêtre visible le plus proche.
  let source: CollectionSummary | null = null;
  for (let n = parent.path.length; n > 0 && !source; n--) {
    const node = findNode(tree, parent.path.slice(0, n));
    if (!node) break;
    source = node.collection;
  }
  return createWithRights(webUrl, target, source);
}

export interface RenameReport {
  done: number;
  /** `name` : nom actuel de la collection en échec. */
  failed: { name: string; error: unknown } | null;
  skipped: number;
}

export async function renameFolder(
  webUrl: string,
  tree: FolderTree,
  from: string[],
  to: string[],
): Promise<RenameReport> {
  if (to.length === 0) throw new OperationError("invalid-name", "empty");
  const nameError = validateFolderName(to[to.length - 1], to.slice(0, -1));
  if (nameError) throw new OperationError("invalid-name", nameError);

  const plan = planRename(tree, from, to);
  if (!plan.ok) throw new OperationError(plan.reason);
  if (plan.changes.some((c) => c.newName.length > MAX_NAME_LENGTH)) {
    throw new OperationError("invalid-name", "too-long");
  }

  // Pas de transaction : au premier rejet on s'arrête, l'appelant peut relancer le même renommage.
  for (const [i, { collection: c, newName }] of plan.changes.entries()) {
    try {
      await updateCollection(webUrl, c.id, { name: newName, accessorIds: c.accessorIds, adminIds: c.adminIds });
    } catch (error) {
      return { done: i, failed: { name: c.name, error }, skipped: plan.changes.length - i - 1 };
    }
  }
  return { done: plan.changes.length, failed: null, skipped: 0 };
}

export async function deleteFolder(webUrl: string, node: FolderNode): Promise<void> {
  if (!node.collection) throw new OperationError("not-found");
  if (node.children.length > 0 || node.collection.mediumCount > 0) throw new OperationError("not-empty");
  // mediumCount vient de l'arbre affiché, peut-être périmé : les fichiers sont relus juste avant de supprimer.
  const { files, unrecognized } = await getCollectionFiles(webUrl, node.collection.id);
  if (files.length > 0 || unrecognized > 0) throw new OperationError("not-empty");
  await deleteCollection(webUrl, node.collection.id);
}
