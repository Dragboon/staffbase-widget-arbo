export interface CollectionSummary {
  id: string;
  name: string;
  accessorIds: string[];
  adminIds: string[];
  mediumCount: number;
}

export interface FolderNode {
  name: string;
  path: string[];
  collection: CollectionSummary | null;
  children: FolderNode[];
}

export interface FolderTree {
  root: FolderNode;
  duplicates: CollectionSummary[];
}

export const FOLDER_MARKER = "/";
export const MAX_NAME_LENGTH = 200;

export const splitPath = (name: string): string[] =>
  name
    .split(FOLDER_MARKER)
    .map((s) => s.trim())
    .filter(Boolean);

export const joinPath = (path: string[]): string => FOLDER_MARKER + path.join(FOLDER_MARKER);

export const isFolderName = (name: string): boolean =>
  name.trimStart().startsWith(FOLDER_MARKER) && splitPath(name).length > 0;

export const samePath = (a: string[], b: string[]): boolean =>
  a.length === b.length && a.every((s, i) => s === b[i]);

export const startsWith = (path: string[], prefix: string[]): boolean =>
  path.length >= prefix.length && samePath(path.slice(0, prefix.length), prefix);

/**
 * Lecture héritée, que Staffbase n'a pas : une collection n'est gardée que si chaque dossier au-dessus d'elle est lisible.
 * `all` (toutes les collections, `null` si inconnues) distingue un dossier illisible, qui la cache, d'un dossier manquant
 * (supprimé ou renommé dans Studio), qui la laisse pour être recréé. Sans `all`, tout dossier absent la cache.
 */
export function inheritReading(visible: CollectionSummary[], all: CollectionSummary[] | null): CollectionSummary[] {
  const paths = (list: CollectionSummary[]): Set<string> => new Set(list.filter((c) => isFolderName(c.name)).map((c) => joinPath(splitPath(c.name))));
  const readable = paths(visible);
  const existing = all && paths(all);
  return visible.filter((c) => {
    if (!isFolderName(c.name)) return true;
    const path = splitPath(c.name);
    return path.slice(0, -1).every((_, i) => {
      const above = joinPath(path.slice(0, i + 1));
      return readable.has(above) || (existing !== null && !existing.has(above));
    });
  });
}

const compareNames = (a: FolderNode, b: FolderNode): number =>
  a.name.localeCompare(b.name, "fr", { numeric: true, sensitivity: "base" });

export function buildTree(collections: CollectionSummary[], rootPath: string[]): FolderTree {
  const root: FolderNode = {
    name: rootPath[rootPath.length - 1] ?? "",
    path: rootPath,
    collection: null,
    children: [],
  };
  const duplicates: CollectionSummary[] = [];

  for (const collection of collections) {
    if (!isFolderName(collection.name)) continue;
    const path = splitPath(collection.name);
    if (!startsWith(path, rootPath)) continue;

    let node = root;
    for (let i = rootPath.length; i < path.length; i++) {
      let child = node.children.find((c) => c.name === path[i]);
      if (!child) {
        child = { name: path[i], path: path.slice(0, i + 1), collection: null, children: [] };
        node.children.push(child);
      }
      node = child;
    }
    if (node.collection) duplicates.push(collection);
    else node.collection = collection;
  }

  const sort = (node: FolderNode) => {
    node.children.sort(compareNames);
    node.children.forEach(sort);
  };
  sort(root);
  return { root, duplicates };
}

export function descendants(node: FolderNode): FolderNode[] {
  return [node, ...node.children.flatMap(descendants)];
}

export function findNode(tree: FolderTree, path: string[]): FolderNode | undefined {
  return descendants(tree.root).find((n) => samePath(n.path, path));
}

export type FolderNameError = "empty" | "separator" | "too-long";

export function validateFolderName(name: string, parent: string[]): FolderNameError | null {
  const trimmed = name.trim();
  if (!trimmed) return "empty";
  if (trimmed.includes(FOLDER_MARKER)) return "separator";
  if (joinPath([...parent, trimmed]).length > MAX_NAME_LENGTH) return "too-long";
  return null;
}

export type RenamePlan =
  | { ok: true; changes: { collection: CollectionSummary; newName: string }[] }
  | { ok: false; reason: "exists" | "into-itself" | "not-found" };

export function planRename(tree: FolderTree, from: string[], to: string[]): RenamePlan {
  const node = findNode(tree, from);
  if (!node) return { ok: false, reason: "not-found" };
  if (startsWith(to, from)) return { ok: false, reason: "into-itself" };

  // Pre-order reversed: every child comes before its parent, deepest first.
  const changes = descendants(node)
    .reverse()
    .flatMap((n) =>
      n.collection
        ? [{ collection: n.collection, newName: joinPath([...to, ...n.path.slice(from.length)]) }]
        : [],
    );

  const batch = new Set(changes.map((c) => c.collection));
  const taken = [
    ...descendants(tree.root).flatMap((n) => (n.collection ? [n.collection] : [])),
    ...tree.duplicates,
  ]
    .filter((c) => !batch.has(c))
    .map((c) => joinPath(splitPath(c.name)));
  if (changes.some((c) => taken.includes(c.newName))) return { ok: false, reason: "exists" };

  return { ok: true, changes };
}
