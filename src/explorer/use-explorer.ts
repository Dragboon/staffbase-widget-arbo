/** Chargements de l'explorateur : arbre des dossiers, fichiers du dossier courant, fichiers pour la recherche. */
import { useCallback, useEffect, useState } from "react";

import { getCollectionFiles, listCollections, type CollectionFile } from "../api/collections";
import { ApiError } from "../api/http";
import { buildTree, descendants, splitPath, type CollectionSummary, type FolderNode, type FolderTree } from "../tree";

export type LoadState<T> = { status: "loading" } | { status: "ready"; data: T } | { status: "error"; httpStatus: number | null };

export type Loaded<T> = LoadState<T> & { reload(): void };

const LOADING = { status: "loading" } as const;

/**
 * Lance `load` quand `key` change (comparée par identité) ou sur `reload()` ;
 * `load === null` : rien à charger. Pendant un `reload()`, les données déjà
 * chargées pour la même clé restent affichées jusqu'à la réponse.
 */
function useLoad<T>(key: unknown, load: ((signal: AbortSignal) => Promise<T>) | null): Loaded<T> {
  const [loaded, setLoaded] = useState<{ key: unknown; state: LoadState<T> } | null>(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!load) {
      return;
    }
    const controller = new AbortController();
    const settle = (state: LoadState<T>): void => {
      if (!controller.signal.aborted) {
        setLoaded({ key, state });
      }
    };
    load(controller.signal).then(
      (data) => settle({ status: "ready", data }),
      (error: unknown) => settle({ status: "error", httpStatus: error instanceof ApiError ? error.status : null }),
    );
    return () => controller.abort();
    // `load` change à chaque rendu ; `key` porte toutes ses entrées.
  }, [key, version]);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { ...(loaded && loaded.key === key ? loaded.state : LOADING), reload };
}

/** Collections visibles, en arbre sous `rootPath`. */
export const useTree = (webUrl?: string, rootPath?: string): Loaded<FolderTree> =>
  useLoad(`${webUrl}\n${rootPath}`, async (signal) => {
    if (!webUrl) {
      throw new Error("Adresse de la plateforme inconnue");
    }
    return buildTree(await listCollections(webUrl, { signal }), splitPath(rootPath ?? ""));
  });

const NO_FILES: CollectionFile[] = [];

/** Fichiers d'un dossier ; `collection === null` (parent invisible) : prêt et vide, sans appel. */
export function useFiles(webUrl: string | undefined, collection: CollectionSummary | null): Loaded<CollectionFile[]> {
  const id = collection?.id;
  const state = useLoad(
    `${webUrl}\n${id}`,
    webUrl && id ? async (signal) => (await getCollectionFiles(webUrl, id, { signal })).files : null,
  );
  return id ? state : { status: "ready", data: NO_FILES, reload: state.reload };
}

export type SearchGroup = { path: string[]; files: CollectionFile[] };

/**
 * Fichiers de `node` et de ses descendants munis d'une collection, groupés par
 * dossier ; `node === null` : pas de recherche. Chaque collection n'est
 * chargée qu'une fois : le cache est lié à l'objet collection, que `reload()`
 * de l'arbre remplace.
 */
export function useSearch(webUrl: string | undefined, node: FolderNode | null): Loaded<SearchGroup[]> {
  const [cache] = useState(() => new WeakMap<CollectionSummary, Promise<CollectionFile[]>>());
  const filesOf = (url: string, collection: CollectionSummary): Promise<CollectionFile[]> => {
    let files = cache.get(collection);
    if (!files) {
      files = getCollectionFiles(url, collection.id).then((r) => r.files);
      // Un échec n'est pas gardé : la recherche suivante réessaie.
      files.catch(() => cache.delete(collection));
      cache.set(collection, files);
    }
    return files;
  };
  return useLoad(
    node,
    webUrl && node
      ? () => {
          // shortcut: recherche limitée à 30 dossiers, passer à POST /api/medialibrary/entries si le client en a plus
          const folders = descendants(node)
            .flatMap((n) => (n.collection ? [{ path: n.path, collection: n.collection }] : []))
            .slice(0, 30);
          return Promise.all(folders.map(async ({ path, collection }) => ({ path, files: await filesOf(webUrl, collection) })));
        }
      : null,
  );
}
