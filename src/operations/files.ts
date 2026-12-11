/** Opérations sur les fichiers d'un dossier (collection) : dépôt de plusieurs fichiers, déplacement. */
import { addEntries, removeEntries } from "../api/collections";
import { uploadMedium } from "../api/media";
import type { CollectionSummary } from "../tree";

export interface UploadReport {
  added: string[];
  failed: { name: string; error: unknown }[];
}

/** Dépose les fichiers un à un, puis les ajoute au dossier en un seul appel. Ne lève jamais. */
export async function uploadFiles(
  webUrl: string,
  folder: CollectionSummary,
  files: File[],
  onProgress?: (done: number, total: number) => void,
): Promise<UploadReport> {
  const ids: string[] = [];
  const names: string[] = [];
  const failed: UploadReport["failed"] = [];
  for (const [i, file] of files.entries()) {
    try {
      ids.push(await uploadMedium(webUrl, file));
      names.push(file.name);
    } catch (error) {
      failed.push({ name: file.name, error });
    }
    onProgress?.(i + 1, files.length);
  }
  if (ids.length === 0) return { added: [], failed };
  try {
    await addEntries(webUrl, folder.id, ids);
  } catch (error) {
    return { added: [], failed: [...failed, ...names.map((name) => ({ name, error }))] };
  }
  return { added: ids, failed };
}

/**
 * Ajoute d'abord à la cible : un échec ne laisse jamais le fichier sans dossier.
 * `false` : ajouté à la cible mais pas retiré de la source, le fichier est dans les deux.
 */
export async function moveFile(webUrl: string, mediumId: string, fromId: string, toId: string): Promise<boolean> {
  if (fromId === toId) return true;
  await addEntries(webUrl, toId, [mediumId]);
  return removeEntries(webUrl, fromId, [mediumId]).then(
    () => true,
    () => false,
  );
}
