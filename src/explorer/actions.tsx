/**
 * Gestion depuis l'explorateur : droit de gestion, opérations (une à la fois),
 * messages dans la zone `role="status"`, barre d'outils et menus « Actions ».
 */
import React, { HTMLAttributes, ReactElement, ReactNode, useEffect, useRef, useState } from "react";

import { addEntries, canManageFiles, listCollections, removeEntries, type CollectionFile } from "../api/collections";
import { ApiError } from "../api/http";
import { deleteMedium, getUsage, getVersions, replaceMedium } from "../api/media";
import { moveFile, uploadFiles } from "../operations/files";
import { createFolder, deleteFolder, OperationError, renameFolder } from "../operations/folders";
import { THEME } from "../platform-style";
import { buildTree, descendants, joinPath, samePath, splitPath, type CollectionSummary, type FolderNode, type FolderTree } from "../tree";
import { ConfirmDialog, DIALOG_CSS, FolderPickerDialog, NameDialog, VersionsDialog } from "./dialogs";
import { texts, type Texts } from "./texts";
import type { Loaded } from "./use-explorer";

export const ACTIONS_CSS =
  DIALOG_CSS +
  `
.dex-toolbar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:0 0 8px}
.dex-menu{position:absolute;right:0;top:100%;z-index:1;min-width:14rem;margin:4px 0 0;padding:4px;list-style:none;background:#fff;border:1px solid ${THEME.divider};border-radius:6px;box-shadow:0 4px 12px rgba(0,0,0,.15)}
.dex-menu .dex-button{display:block;width:100%;border:0;text-align:left}
.dex-hidden{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.dex-drop{outline:2px dashed ${THEME.link};outline-offset:2px}
`;

const isForbidden = (error: unknown): boolean => error instanceof ApiError && error.status === 403;

function errorText(error: unknown, t: Texts): string {
  if (isForbidden(error)) {
    return t.forbidden;
  }
  if (error instanceof OperationError) {
    return error.reason === "invalid-name" ? t.invalidName[error.detail ?? "empty"] : t.reasons[error.reason];
  }
  return t.failed;
}

export type Manager = {
  canManage: boolean;
  busy: boolean;
  notice: ReactNode;
  dialog: ReactNode;
  webUrl: string;
  lang?: string;
  t: Texts;
  /** Arbre affiché, pour les listes de dossiers à choisir. */
  tree(): FolderTree;
  /** Arbre relu sur la plateforme : créer, renommer, déplacer partent de lui, car un PUT réécrit les droits. */
  fresh(): Promise<FolderTree>;
  show(dialog: ReactNode): void;
  close(): void;
  /** Ferme la fenêtre, lance l'opération, affiche son message, puis recharge dossiers et fichiers, même après un échec. */
  run(task: () => Promise<ReactNode>): void;
  /** Lecture préalable à une fenêtre (usages, versions), sous `busy` comme une opération. */
  read<T>(load: () => Promise<T>, then: (value: T) => void): void;
  rename(from: string[], to: string[]): void;
  upload(folder: CollectionSummary, files: File[]): void;
};

export function useManager(
  { webUrl = "", rootPath, allowEdit, pageLanguage }: { webUrl?: string; rootPath?: string; allowEdit?: string; pageLanguage?: string },
  tree: Loaded<FolderTree>,
  files: Loaded<unknown>,
): Manager {
  const t = texts(pageLanguage);
  const [granted, setGranted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<ReactNode>(null);
  const [dialog, setDialog] = useState<ReactNode>(null);
  const dialogs = useRef(0);
  const latest = useRef(tree);
  latest.current = tree;

  useEffect(() => {
    let live = true;
    void (async () => {
      if (webUrl && allowEdit !== "false" && (await canManageFiles(webUrl)) && live) {
        setGranted(true);
      }
    })();
    return () => {
      live = false;
    };
  }, [webUrl, allowEdit]);

  const current = (): FolderTree => {
    const state = latest.current;
    if (state.status !== "ready") {
      throw new Error("Arbre des dossiers non chargé");
    }
    return state.data;
  };

  const run = async (task: () => Promise<ReactNode>): Promise<void> => {
    setDialog(null);
    setBusy(true);
    setNotice(null);
    try {
      setNotice(await task());
    } catch (error) {
      setNotice(errorText(error, t));
    } finally {
      // Même après un échec : une opération interrompue a pu changer une partie des dossiers.
      tree.reload();
      files.reload();
      setBusy(false);
    }
  };

  // Sans `busy`, une lecture lente ouvrirait sa fenêtre par-dessus une autre, ouverte entre-temps.
  const read = async <T,>(load: () => Promise<T>, then: (value: T) => void): Promise<void> => {
    setBusy(true);
    try {
      then(await load());
    } catch (error) {
      setNotice(errorText(error, t));
    } finally {
      setBusy(false);
    }
  };

  const fresh = async (): Promise<FolderTree> => buildTree(await listCollections(webUrl), splitPath(rootPath ?? ""));

  // renameFolder ne lève pas sur un échec d'API : il rend un rapport, et l'arbre est rechargé dans tous les cas.
  const rename = (from: string[], to: string[]): void =>
    void run(async () => {
      const report = await renameFolder(webUrl, await fresh(), from, to);
      if (!report.failed) {
        return t.renamed(report.done);
      }
      return (
        <>
          {t.renameStopped(report.done, report.done + 1 + report.skipped, joinPath(splitPath(report.failed.name)))}
          {isForbidden(report.failed.error) && ` ${t.forbidden}`}{" "}
          <button type="button" className="dex-button" onClick={() => rename(from, to)}>
            {t.retry}
          </button>
        </>
      );
    });

  const upload = (folder: CollectionSummary, chosen: File[]): void => {
    if (chosen.length === 0) {
      return;
    }
    void run(async () => {
      setNotice(t.uploading(0, chosen.length));
      const { added, failed } = await uploadFiles(webUrl, folder, chosen, (done, total) => setNotice(t.uploading(done, total)));
      return [
        added.length > 0 && t.uploaded(added.length),
        failed.length > 0 && t.uploadFailed(failed.map((f) => f.name)),
        failed.some((f) => isForbidden(f.error)) && t.forbidden,
      ]
        .filter(Boolean)
        .join(" ");
    });
  };

  return {
    canManage: granted && allowEdit !== "false",
    busy,
    notice,
    dialog,
    webUrl,
    lang: pageLanguage,
    t,
    tree: current,
    fresh,
    // Une clé par fenêtre : React en monte une neuve au lieu de relabelliser celle d'avant (et son bouton de confirmation).
    show: (shown) => setDialog(<React.Fragment key={++dialogs.current}>{shown}</React.Fragment>),
    close: () => setDialog(null),
    run,
    read,
    rename,
    upload,
  };
}

/** Bouton « Actions » qui déplie ses commandes ; une commande choisie replie le menu et rend le focus au bouton. */
function ActionMenu({ m, name, items }: { m: Manager; name: string; items: [string, () => void][] }): ReactElement {
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const shut = (): void => {
    setOpen(false);
    toggle.current?.focus();
  };
  return (
    <div style={{ position: "relative", flex: "0 0 auto" }} onKeyDown={(e) => e.key === "Escape" && open && shut()}>
      <button ref={toggle} type="button" className="dex-button" aria-expanded={open} aria-label={m.t.actionsFor(name)} disabled={m.busy} onClick={() => setOpen(!open)}>
        {m.t.actions}
      </button>
      {open && (
        <ul className="dex-menu">
          {items.map(([label, action]) => (
            <li key={label}>
              <button
                type="button"
                className="dex-button"
                disabled={m.busy}
                onClick={() => {
                  shut();
                  action();
                }}
              >
                {label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** « Nouveau dossier » (aussi à la racine sans collection), « Déposer des fichiers », lien vers les droits dans Studio. */
export function Toolbar({ m, node, isRoot }: { m: Manager; node: FolderNode; isRoot: boolean }): ReactElement {
  const { t } = m;
  const folder = node.collection;
  const create = (): void =>
    m.show(
      <NameDialog
        lang={m.lang}
        title={t.newFolder}
        confirmLabel={t.create}
        onCancel={m.close}
        onSubmit={(name) =>
          m.run(async () => {
            await createFolder(m.webUrl, await m.fresh(), node, name);
            return t.created(joinPath([...node.path, name.trim()]));
          })
        }
      />,
    );
  const choose = (e: React.ChangeEvent<HTMLInputElement>): void => {
    if (folder) {
      m.upload(folder, Array.from(e.target.files ?? []));
    }
    e.target.value = "";
  };
  return (
    <div className="dex-toolbar">
      {(folder || isRoot) && (
        <button type="button" className="dex-button" disabled={m.busy} onClick={create}>
          {t.newFolder}
        </button>
      )}
      {folder && (
        <label className="dex-button">
          {t.upload}
          <input type="file" multiple className="dex-hidden" disabled={m.busy} onChange={choose} />
        </label>
      )}
      <a href={`${m.webUrl.replace(/\/+$/, "")}/studio/filemanager/collections`} target="_blank" rel="noopener noreferrer" style={{ color: THEME.link }}>
        {t.studioRights}
      </a>
    </div>
  );
}

/** Renommer, déplacer, supprimer un sous-dossier muni d'une collection. */
export function FolderActions({ m, node }: { m: Manager; node: FolderNode }): ReactElement {
  const { t, lang } = m;
  const parent = node.path.slice(0, -1);
  const rename = (): void =>
    m.show(
      <NameDialog
        lang={lang}
        title={t.renameTitle(node.name)}
        confirmLabel={t.rename}
        initial={node.name}
        onCancel={m.close}
        onSubmit={(name) => (name.trim() === node.name ? m.close() : m.rename(node.path, [...parent, name.trim()]))}
      />,
    );
  // Ni le dossier, ni ses descendants, ni son parent actuel (rien à déplacer : renameFolder le refuserait).
  const targets = (): FolderNode[] =>
    descendants(m.tree().root).filter((f) => !samePath(f.path.slice(0, node.path.length), node.path) && !samePath(f.path, parent));
  const move = (): void =>
    m.show(
      <FolderPickerDialog
        lang={lang}
        title={t.moveTitle(node.name)}
        folders={targets()}
        onCancel={m.close}
        onPick={(target) => m.rename(node.path, [...target.path, node.name])}
      />,
    );
  const remove = (): void =>
    m.show(
      <ConfirmDialog
        lang={lang}
        destructive
        title={t.deleteFolderTitle(node.name)}
        confirmLabel={t.delete}
        onCancel={m.close}
        onConfirm={() => m.run(() => deleteFolder(m.webUrl, node).then(() => t.folderDeleted))}
      />,
    );
  return (
    <ActionMenu
      m={m}
      name={node.name}
      items={[
        [t.rename, rename],
        [t.move, move],
        [t.delete, remove],
      ]}
    />
  );
}

/** Actions sur un fichier du dossier courant `folder`. */
export function FileActions({ m, file, folder }: { m: Manager; file: CollectionFile; folder: CollectionSummary }): ReactElement {
  const { t, webUrl, lang } = m;
  // Confirmation d'une action destructrice, puis l'opération.
  const ask = (title: string, label: string, task: () => Promise<string>, body: ReactNode): void =>
    m.show(
      <ConfirmDialog lang={lang} destructive title={title} confirmLabel={label} onCancel={m.close} onConfirm={() => m.run(task)}>
        {body}
      </ConfirmDialog>,
    );
  const pick = (title: string, act: (to: CollectionSummary, path: string) => Promise<string>) => (): void =>
    m.show(
      <FolderPickerDialog
        lang={lang}
        title={title}
        folders={descendants(m.tree().root).filter((f) => f.collection && f.collection.id !== folder.id)}
        onCancel={m.close}
        onPick={(target) => m.run(() => act(target.collection as CollectionSummary, joinPath(target.path)))}
      />,
    );
  const newVersion = (): void => {
    // Champs non contrôlés : leurs valeurs sont lues à la confirmation.
    let chosen: File | undefined;
    let note = "";
    const save = (): void => {
      const picked = chosen;
      if (picked) {
        m.run(() => replaceMedium(webUrl, file.id, picked, note).then(() => t.versionSaved));
      }
    };
    m.show(
      <ConfirmDialog lang={lang} title={t.versionTitle(file.name)} confirmLabel={t.save} onCancel={m.close} onConfirm={save}>
        <label>
          {t.file}
          <input
            type="file"
            required
            onChange={(e) => {
              chosen = e.target.files?.[0];
            }}
          />
        </label>
        <label>
          {t.note}
          <input
            onChange={(e) => {
              note = e.target.value;
            }}
          />
        </label>
      </ConfirmDialog>,
    );
  };
  const history = (): void =>
    m.read(
      () => getVersions(webUrl, file.id),
      (versions) => m.show(<VersionsDialog lang={lang} title={t.historyTitle(file.name)} versions={versions} onClose={m.close} />),
    );
  // Les pages qui utilisent le fichier sont lues avant la confirmation ; « Annuler » n'appelle rien.
  const destroy = (): void =>
    m.read(() => getUsage(webUrl, file.id), ({ pages, partial }) => {
      const list = pages.map((page, i) => (
        <li key={i}>
          {page.link ? (
            <a href={page.link} target="_blank" rel="noopener noreferrer" style={{ color: THEME.link }}>
              {page.title || t.untitledPage}
            </a>
          ) : (
            page.title || t.untitledPage
          )}
        </li>
      ));
      const body = (
        <>
          {list.length > 0 && (
            <>
              <p>{t.usedOn}</p>
              <ul>{list}</ul>
            </>
          )}
          {partial ? <p>{t.usageIncomplete}</p> : list.length === 0 && <p>{t.unused}</p>}
          <p>{t.deleteFileBody}</p>
        </>
      );
      ask(t.deleteFileTitle(file.name), t.delete, () => deleteMedium(webUrl, file.id).then(() => t.fileDeleted), body);
    });
  const remove = (): void =>
    ask(t.removeTitle(file.name), t.remove, () => removeEntries(webUrl, folder.id, [file.id]).then(() => t.fileRemoved), <p>{t.removeBody}</p>);
  return (
    <ActionMenu
      m={m}
      name={file.name}
      items={[
        [
          t.move,
          pick(t.moveTitle(file.name), async (to, path) =>
            (await moveFile(webUrl, file.id, folder.id, to.id)) ? t.fileMoved(path) : t.copiedNotRemoved(path, joinPath(splitPath(folder.name))),
          ),
        ],
        [t.copyTo, pick(t.copyTitle(file.name), (to, path) => addEntries(webUrl, to.id, [file.id]).then(() => t.fileCopied(path)))],
        [t.removeFromFolder, remove],
        [t.newVersion, newVersion],
        [t.history, history],
        [t.deleteFile, destroy],
      ]}
    />
  );
}

/** Dépôt par glisser-déposer sur la liste ; `folder === null` : pas de zone. */
export function useDropZone(m: Manager, folder: CollectionSummary | null): HTMLAttributes<HTMLElement> {
  const [over, setOver] = useState(false);
  if (!folder) {
    return {};
  }
  return {
    className: over ? "dex-drop" : undefined,
    style: { minHeight: "3em" },
    onDragOver: (e) => {
      e.preventDefault();
      setOver(true);
    },
    onDragLeave: () => setOver(false),
    onDrop: (e) => {
      e.preventDefault();
      setOver(false);
      if (!m.busy) {
        m.upload(folder, Array.from(e.dataTransfer.files));
      }
    },
  };
}
