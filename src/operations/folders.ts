import { getIdentity } from "../api/accessors";
import { createCollection, deleteCollection, getCollectionFiles, updateCollection } from "../api/collections";
import {
  findNode,
  joinPath,
  MAX_NAME_LENGTH,
  planRename,
  validateFolderName,
  type CollectionSummary,
  type FolderNameError,
  type FolderNode,
  type FolderTree,
} from "../tree";

export type OperationReason = "exists" | "into-itself" | "not-found" | "not-empty" | "invalid-name";

export class OperationError extends Error {
  public constructor(
    public readonly reason: OperationReason,
    public readonly detail?: FolderNameError,
  ) {
    super(reason);
    this.name = "OperationError";
  }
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

  // Les droits ne sont pas hérités côté plateforme : on copie ceux de l'ancêtre le plus proche.
  let source: CollectionSummary | null = null;
  for (let n = parent.path.length; n > 0 && !source; n--) {
    const node = findNode(tree, parent.path.slice(0, n));
    if (!node) break;
    source = node.collection;
  }
  // Sous un parent sans collection visible, peut-être restreint, le dossier reste réservé à son créateur.
  const readers = parent.path.length === 0 ? [(await getIdentity(webUrl)).everyoneId] : [];
  return createCollection(webUrl, {
    name: joinPath(target),
    accessorIds: source?.accessorIds ?? readers,
    adminIds: source?.adminIds ?? [],
  });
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
