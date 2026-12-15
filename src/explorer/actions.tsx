/**
 * Gestion depuis l'explorateur : droit de gestion, opérations (une à la fois),
 * messages dans la zone `role="status"`, barre d'outils, menus « Actions » et menu du clic droit.
 */
import React, { HTMLAttributes, MouseEvent, ReactElement, ReactNode, RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";

import { getIdentity, searchAccessors, type Identity } from "../api/accessors";
import { addEntries, canManageFiles, listCollections, removeEntries, type CollectionFile } from "../api/collections";
import { ApiError } from "../api/http";
import { deleteMedium, getUsage, getVersions, replaceMedium } from "../api/media";
import { moveFile, uploadFiles } from "../operations/files";
import { createFolder, deleteFolder, ensureFolder, OperationError, renameFolder } from "../operations/folders";
import { readRights, saveRights } from "../operations/rights";
import { ancestorChain, THEME } from "../platform-style";
import {
  buildTree,
  descendants,
  findNode,
  joinPath,
  samePath,
  splitPath,
  validateFolderName,
  type CollectionSummary,
  type FolderNode,
  type FolderTree,
} from "../tree";
import { ConfirmDialog, ContextMenu, DIALOG_CSS, FolderPickerDialog, NameDialog, VersionsDialog, type Command } from "./dialogs";
import { RIGHTS_CSS, RightsDialog } from "./rights-dialog";
import { texts, type Texts } from "./texts";
import type { Loaded } from "./use-explorer";

export const ACTIONS_CSS =
  DIALOG_CSS +
  RIGHTS_CSS +
  `
.dex-toolbar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:0 0 8px}
.dex-menu{position:absolute;right:0;top:100%;z-index:1;min-width:14rem;margin:4px 0 0;padding:4px;list-style:none;background:#fff;border:1px solid ${THEME.divider};border-radius:6px;box-shadow:0 4px 12px rgba(0,0,0,.15)}
.dex-menu-up{top:auto;bottom:100%;margin:0 0 4px}
.dex-menu-left{right:auto;left:0}
.dex-more{width:32px!important;height:32px!important;padding:0!important}
.dex-hidden{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.dex-drop{outline:2px dashed ${THEME.link};outline-offset:-2px}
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

/** Ce que l'explorateur fait du dossier ouvert après une opération réussie sur un dossier. */
export type Navigation = {
  /** Le dossier ouvert, s'il est `from` ou en dessous, passe sous `to` ; `to === null` (supprimé) : le parent de `from` s'ouvre. */
  follow(from: string[], to: string[] | null): void;
  /** Déplie `path` et ses parents. */
  expand(path: string[]): void;
};

export type Manager = {
  /** Accès aux Fichiers de Studio, personne identifiée, gestion permise par le bloc. */
  canManage: boolean;
  /**
   * Commandes offertes sur `node`, comme Studio : la personne est administratrice, ou la liste « Gérer » contient son
   * identifiant, tous les utilisateurs ou un de ses groupes. Un dossier manquant est jugé sur le plus proche dossier
   * au-dessus de lui ; sans dossier au-dessus, il se crée.
   */
  manages(node: FolderNode): boolean;
  busy: boolean;
  notice: ReactNode;
  dialog: ReactNode;
  webUrl: string;
  lang?: string;
  t: Texts;
  nav: Navigation;
  /** Arbre affiché, pour les listes de dossiers à choisir. */
  tree(): FolderTree;
  /** Arbre relu sur la plateforme : créer, renommer, déplacer partent de lui, car un PUT réécrit les droits. */
  fresh(): Promise<FolderTree>;
  show(dialog: ReactNode): void;
  close(): void;
  /**
   * Ferme la fenêtre, affiche « Opération en cours… », lance l'opération, recharge dossiers et fichiers même après un
   * échec, puis affiche son message ; `busy` jusqu'à l'arrivée des rechargements.
   */
  run(task: () => Promise<ReactNode>): void;
  /** Lecture préalable à une fenêtre (usages, versions), sous `busy` comme une opération. */
  read<T>(load: () => Promise<T>, then: (value: T) => void): void;
  /**
   * Dossier sur lequel agir, dans une opération ou une lecture : recréé s'il manque sur la plateforme, ce que le message
   * annonce ; sous son nom actuel s'il a été renommé depuis l'affichage.
   */
  ensure(node: FolderNode): Promise<CollectionSummary>;
  rename(node: FolderNode, to: string[]): void;
  upload(node: FolderNode, files: File[]): void;
};

export function useManager(
  { webUrl = "", rootPath, allowEdit, pageLanguage }: { webUrl?: string; rootPath?: string; allowEdit?: string; pageLanguage?: string },
  tree: Loaded<FolderTree>,
  files: Loaded<unknown>,
  nav: Navigation,
  title: RefObject<HTMLElement | null>,
): Manager {
  const t = texts(pageLanguage);
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<ReactNode>(null);
  const [dialog, setDialog] = useState<ReactNode>(null);
  const dialogs = useRef(0);
  const latest = useRef(tree);
  latest.current = tree;

  useEffect(() => {
    let live = true;
    void (async () => {
      if (webUrl && allowEdit !== "false" && (await canManageFiles(webUrl))) {
        // Sans identité, pas de gestion : on ne saurait pas quels dossiers la personne gère.
        const me = await getIdentity(webUrl).catch(() => null);
        if (live) setIdentity(me);
      }
    })();
    return () => {
      live = false;
    };
  }, [webUrl, allowEdit]);

  // Élément focalisé avant la suite lecture, fenêtre, opération : relevé avant que `busy` ne désactive les boutons, qui perdent alors le focus.
  const before = useRef<HTMLElement | null>(null);
  // Racine du nœud : `document` ne verrait que l'hôte de la shadow root, qui rend `null` si le focus est hors du bloc.
  const focused = (): HTMLElement | null =>
    ((title.current?.getRootNode() as Document | ShadowRoot | undefined)?.activeElement ?? document.activeElement) as HTMLElement | null;
  const remember = (): void => {
    before.current ??= focused();
  };
  // Ni opération ni fenêtre : le focus perdu revient à cet élément, ou au titre du dossier ouvert s'il a disparu.
  useEffect(() => {
    const from = before.current;
    if (busy || dialog || !from) {
      return;
    }
    before.current = null;
    const now = focused();
    const lost = !now?.isConnected || now === document.body;
    if (lost && from !== document.body) {
      (from.isConnected && !from.matches(":disabled") ? from : title.current)?.focus();
    }
  }, [busy, dialog]);

  const current = (): FolderTree => {
    const state = latest.current;
    if (state.status !== "ready") {
      throw new Error("Arbre des dossiers non chargé");
    }
    return state.data;
  };

  // Annonce d'un dossier recréé, placée devant le résultat de l'opération en cours.
  const restored = useRef("");
  const conclude = (result: ReactNode): void => {
    const announce = restored.current;
    restored.current = "";
    setNotice(
      announce ? (
        <>
          {announce} {result}
        </>
      ) : (
        result
      ),
    );
  };

  const ensure = async (node: FolderNode): Promise<CollectionSummary> => {
    const found = await ensureFolder(webUrl, node);
    const path = splitPath(found.folder.name);
    const moved = !samePath(path, node.path);
    if (found.restored) {
      restored.current = t.restored(joinPath(path));
    }
    if (moved) {
      nav.follow(node.path, path);
    }
    if (found.restored || moved) {
      await tree.reload();
    }
    return found.folder;
  };

  const run = async (task: () => Promise<ReactNode>): Promise<void> => {
    remember();
    setDialog(null);
    setBusy(true);
    setNotice(t.working);
    let result: ReactNode;
    try {
      result = await task();
    } catch (error) {
      result = errorText(error, t);
    }
    // Même après un échec : une opération interrompue a pu changer une partie des dossiers. Occupé jusqu'à
    // l'arrivée des rechargements : avant, l'ancien arbre s'afficherait (l'ancêtre d'un dossier renommé) avec des commandes actives.
    await Promise.all([tree.reload(), files.reload()]);
    conclude(result);
    setBusy(false);
  };

  // Sans `busy`, une lecture lente ouvrirait sa fenêtre par-dessus une autre, ouverte entre-temps.
  const read = async <T,>(load: () => Promise<T>, then: (value: T) => void): Promise<void> => {
    remember();
    // Le message d'avant s'efface : le même refus deux fois de suite est de nouveau annoncé et amené à l'écran.
    setNotice(null);
    setBusy(true);
    try {
      then(await load());
      conclude(null);
    } catch (error) {
      conclude(errorText(error, t));
    } finally {
      setBusy(false);
    }
  };

  const fresh = async (): Promise<FolderTree> => buildTree(await listCollections(webUrl), splitPath(rootPath ?? ""));

  // renameFolder ne lève pas sur un échec d'API : il rend un rapport, et l'arbre est rechargé dans tous les cas.
  const rename = (node: FolderNode, to: string[]): void =>
    void run(async () => {
      const from = node.path;
      // Déplacé ou renommé par quelqu'un depuis l'affichage : `to`, bâti sur l'ancien chemin, le sortirait de sa nouvelle place.
      if (!samePath(splitPath((await ensure(node)).name), from)) {
        throw new OperationError("not-found");
      }
      const report = await renameFolder(webUrl, await fresh(), from, to);
      if (!report.failed) {
        nav.follow(from, to);
        return t.renamed(report.done);
      }
      return (
        <>
          {t.renameStopped(report.done, report.done + 1 + report.skipped, joinPath(splitPath(report.failed.name)))}
          {isForbidden(report.failed.error) && ` ${t.forbidden}`}{" "}
          <button type="button" className="dex-btn" onClick={() => rename(node, to)}>
            {t.retry}
          </button>
        </>
      );
    });

  const upload = (node: FolderNode, chosen: File[]): void => {
    if (chosen.length === 0) {
      return;
    }
    void run(async () => {
      const folder = await ensure(node);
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

  const canManage = identity !== null && allowEdit !== "false";
  const manages = (node: FolderNode): boolean => {
    if (!canManage) {
      return false;
    }
    let folder = node.collection;
    for (let n = node.path.length - 1; !folder && n > 0; n--) {
      folder = findNode(current(), node.path.slice(0, n))?.collection ?? null;
    }
    const { userId, everyoneId, admin, groupIds } = identity;
    return !folder || admin || folder.adminIds.some((id) => id === userId || id === everyoneId || groupIds.includes(id));
  };

  return {
    canManage,
    manages,
    busy,
    notice,
    dialog,
    webUrl,
    lang: pageLanguage,
    t,
    nav,
    tree: current,
    fresh,
    // Une clé par fenêtre : React en monte une neuve au lieu de relabelliser celle d'avant (et son bouton de confirmation).
    show: (shown) => {
      remember();
      setDialog(<React.Fragment key={++dialogs.current}>{shown}</React.Fragment>);
    },
    close: () => setDialog(null),
    run,
    read,
    ensure,
    rename,
    upload,
  };
}

/**
 * Bouton qui déplie ses commandes ; une commande choisie replie le menu et rend le focus au bouton.
 * `label` : contenu visible ; `name` : nom accessible complet.
 */
function ActionMenu({ m, label, name, items, compact }: { m: Manager; label: ReactNode; name: string; items: Command[]; compact?: boolean }): ReactElement {
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false);
  // Aligné à gauche du bouton, décalé d'autant de pixels ; `undefined` : aligné à droite.
  const [shift, setShift] = useState<number>();
  const box = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const shut = (): void => {
    setOpen(false);
    toggle.current?.focus();
  };
  // Un clic hors du menu le ferme, même hors du bloc : vu de `document`, seul `composedPath()` montre l'intérieur de la shadow root.
  useEffect(() => {
    if (!open) {
      return;
    }
    const away = (e: Event): void => {
      if (!e.composedPath().includes(box.current as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  // Vers le haut quand la place manque dessous et que c'est mieux dessus ; à gauche quand elle manque à gauche.
  useLayoutEffect(() => {
    if (!open || !toggle.current || !list.current) {
      return;
    }
    // Place disponible : le bloc, moins ce que coupe chaque ancêtre, même hors de la shadow root (Staffbase enveloppe le
    // bloc d'un `overflow:hidden` exactement à sa hauteur). En hauteur, la fenêtre compte à part : la page défile.
    const area = { top: -Infinity, bottom: Infinity, left: 0, right: window.innerWidth };
    for (const el of ancestorChain(toggle.current, Infinity)) {
      if (el.matches(".dex") || /auto|scroll|hidden|clip/.test(getComputedStyle(el).overflowY)) {
        const rect = el.getBoundingClientRect();
        area.top = Math.max(area.top, rect.top);
        area.bottom = Math.min(area.bottom, rect.bottom);
        area.left = Math.max(area.left, rect.left);
        // Sans la barre de défilement.
        area.right = Math.min(area.right, rect.left + el.clientWidth);
      }
    }
    const button = toggle.current.getBoundingClientRect();
    const menu = list.current.getBoundingClientRect();
    // 4 px : la marge entre le bouton et le menu.
    const need = menu.height + 4;
    const above = button.top - area.top;
    const below = area.bottom - button.bottom;
    const seenAbove = Math.min(above, button.top);
    const seenBelow = Math.min(below, window.innerHeight - button.bottom);
    // Le côté où les ancêtres coupent le moins le menu (défiler n'y changerait rien) ; à égalité, le plus visible.
    const gain = Math.min(above, need) - Math.min(below, need) || seenAbove - seenBelow;
    setUp(seenBelow < need && gain > 0);
    // Depuis le bouton, pas depuis la place actuelle du menu, qui dépend de l'ouverture d'avant.
    const start = Math.max(area.left, Math.min(button.left, area.right - menu.width));
    setShift(button.right - menu.width < area.left ? start - button.left : undefined);
  }, [open]);
  return (
    <div
      ref={box}
      style={{ position: "relative", flex: "0 0 auto" }}
      onKeyDown={(e) => e.key === "Escape" && open && shut()}
      onBlur={(e) => e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node) && setOpen(false)}
    >
      <button
        ref={toggle}
        type="button"
        className={compact ? "dex-btn dex-more" : "dex-btn"}
        aria-expanded={open}
        aria-label={name}
        disabled={m.busy}
        onClick={() => setOpen(!open)}
      >
        {label}
      </button>
      {open && (
        <ul ref={list} className={`dex-menu${up ? " dex-menu-up" : ""}${shift === undefined ? "" : " dex-menu-left"}`} style={{ marginLeft: shift }}>
          {items.map(([item, action]) => (
            <li key={item}>
              <button
                type="button"
                className="dex-btn"
                disabled={m.busy}
                onClick={() => {
                  shut();
                  action();
                }}
              >
                {item}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Erreur de saisie d'un nom sous `parent` : nom invalide, ou porté par un frère dans l'arbre affiché ; `self` : nom
 * actuel du dossier renommé. Créer peut donner une collection à un frère qui n'en a pas ; renommer fusionnerait les deux.
 */
const nameError =
  (m: Manager, parent: string[], self?: string) =>
  (name: string): string | null => {
    const trimmed = name.trim();
    const invalid = validateFolderName(trimmed, parent);
    if (invalid) {
      return m.t.invalidName[invalid];
    }
    return trimmed !== self && findNode(m.tree(), parent)?.children.some((c) => c.name === trimmed && (c.collection || self !== undefined)) ? m.t.reasons.exists : null;
  };

/**
 * Commandes d'un dossier. `create` : « Nouveau sous-dossier » (« Nouveau dossier » tout en haut, où il n'y a pas de dossier) ;
 * `others` : renommer, déplacer, gérer les droits, supprimer ; les droits seuls à la racine de l'explorateur (réglage de la page).
 * Un dossier sans collection, qui a toujours des sous-dossiers, ne se supprime pas ; les autres commandes le recréent.
 */
function folderCommands(m: Manager, node: FolderNode, isRoot: boolean): { create: Command; others: Command[] } {
  const { t, lang } = m;
  const isFolder = node.path.length > 0;
  const parent = node.path.slice(0, -1);
  const newLabel = isFolder ? t.newSubfolder : t.newFolder;
  // Dans un dossier qu'elle ne peut pas voir, la personne peut quand même créer un dossier, réservé à elle seule.
  const currentPath = (): Promise<string[]> =>
    m.ensure(node).then(
      (folder) => splitPath(folder.name),
      (error: unknown) => {
        if (error instanceof OperationError && error.reason === "hidden") {
          return node.path;
        }
        throw error;
      },
    );
  const create = (): void =>
    m.show(
      <NameDialog
        lang={lang}
        title={newLabel}
        confirmLabel={t.create}
        validate={nameError(m, node.path)}
        onCancel={m.close}
        onSubmit={(name) =>
          m.run(async () => {
            const path = isFolder ? await currentPath() : node.path;
            await createFolder(m.webUrl, await m.fresh(), { ...node, path }, name);
            m.nav.expand(path);
            return t.created(joinPath([...path, name.trim()]));
          })
        }
      />,
    );
  const rename = (): void =>
    m.show(
      <NameDialog
        lang={lang}
        title={t.renameTitle(node.name)}
        confirmLabel={t.rename}
        initial={node.name}
        validate={nameError(m, parent, node.name)}
        onCancel={m.close}
        onSubmit={(name) => (name.trim() === node.name ? m.close() : m.rename(node, [...parent, name.trim()]))}
      />,
    );
  // Ni le dossier, ni ses descendants, ni son parent actuel (rien à déplacer : renameFolder le refuserait).
  const targets = (): FolderNode[] =>
    descendants(m.tree().root).filter((f) => !samePath(f.path.slice(0, node.path.length), node.path) && !samePath(f.path, parent) && m.manages(f));
  const move = (): void =>
    m.show(
      <FolderPickerDialog
        lang={lang}
        title={t.moveTitle(node.name)}
        folders={targets()}
        onCancel={m.close}
        onPick={(target) => m.rename(node, [...target.path, node.name])}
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
        onConfirm={() =>
          m.run(async () => {
            await deleteFolder(m.webUrl, node);
            m.nav.follow(node.path, null);
            return t.folderDeleted;
          })
        }
      />,
    );
  const manageRights = (): void =>
    m.read(
      async () => {
        const { id } = await m.ensure(node);
        return { id, rights: await readRights(m.webUrl, id) };
      },
      ({ id, rights }) =>
        m.show(
          <RightsDialog
            lang={lang}
            title={t.rightsTitle(node.name)}
            rights={rights}
            search={(query, signal) => searchAccessors(m.webUrl, query, signal)}
            onCancel={m.close}
            subfolders={node.children.length > 0}
            onSubmit={(chosen, withSubfolders) =>
              m.run(async () => {
                const { updated, failed } = await saveRights(m.webUrl, id, chosen, withSubfolders);
                return [
                  t.rightsSaved(updated),
                  failed.length > 0 && t.rightsFailed(failed.map((f) => joinPath(splitPath(f.name)))),
                  failed.some((f) => isForbidden(f.error)) && t.forbidden,
                ]
                  .filter(Boolean)
                  .join(" ");
              })
            }
          />,
        ),
    );
  const rights: Command[] = isFolder ? [[t.rights, manageRights]] : [];
  const deletion: Command[] = node.collection ? [[t.delete, remove]] : [];
  return {
    create: [newLabel, create],
    others: isRoot ? rights : [[t.rename, rename], [t.move, move], ...rights, ...deletion],
  };
}

/** Menu du clic droit (ou de la touche Menu) sur un dossier ; pour un lecteur, celui du navigateur. */
export function openFolderMenu(m: Manager, node: FolderNode, isRoot: boolean, e: MouseEvent): void {
  if (!m.manages(node) || m.busy) {
    return;
  }
  const { create, others } = folderCommands(m, node, isRoot);
  e.preventDefault();
  m.show(
    <ContextMenu label={m.t.folderActionsFor(node.name || m.t.allFolders)} at={{ x: e.clientX, y: e.clientY }} items={[create, ...others]} onClose={m.close} />,
  );
}

/** Barre du dossier ouvert : « Déposer des fichiers », créer un dossier, menu « Dossier », lien vers Studio. */
export function Toolbar({ m, node, isRoot }: { m: Manager; node: FolderNode; isRoot: boolean }): ReactElement {
  const { t } = m;
  const { create, others } = folderCommands(m, node, isRoot);
  const choose = (e: React.ChangeEvent<HTMLInputElement>): void => {
    m.upload(node, Array.from(e.target.files ?? []));
    e.target.value = "";
  };
  return (
    <div className="dex-toolbar">
      {node.path.length > 0 && (
        <label className="dex-btn">
          {t.upload}
          <input type="file" multiple className="dex-hidden" disabled={m.busy} onChange={choose} />
        </label>
      )}
      <button type="button" className="dex-btn" disabled={m.busy} onClick={create[1]}>
        {create[0]}
      </button>
      {others.length > 0 && (
        <ActionMenu
          m={m}
          label={
            <span>
              {t.folderMenu} <span aria-hidden="true">▾</span>
            </span>
          }
          name={t.folderActionsFor(node.name)}
          items={others}
        />
      )}
      <a href={`${m.webUrl.replace(/\/+$/, "")}/studio/filemanager/collections`} target="_blank" rel="noopener noreferrer" style={{ color: THEME.link }}>
        {t.studioRights}
      </a>
    </div>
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
        folders={descendants(m.tree().root).filter((f) => f.path.length > 0 && f.collection?.id !== folder.id && m.manages(f))}
        onCancel={m.close}
        onPick={(target) =>
          m.run(async () => {
            const to = await m.ensure(target);
            return act(to, joinPath(splitPath(to.name)));
          })
        }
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
      compact
      label={<span aria-hidden="true">⋯</span>}
      name={t.actionsFor(file.name)}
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

/**
 * Dépôt par glisser-déposer sur le volet du dossier ouvert ; inactif si `node === null` ou pendant une opération :
 * le fichier est alors refusé, pour que le navigateur ne l'ouvre pas à la place de la page.
 */
export function useDropZone(m: Manager, node: FolderNode | null): HTMLAttributes<HTMLElement> {
  const [over, setOver] = useState(false);
  const target = m.busy ? null : node;
  return {
    className: over && target ? "dex-main dex-drop" : "dex-main",
    onDragOver: (e) => {
      // Du texte glissé vers la recherche reste l'affaire du navigateur.
      if (!e.dataTransfer.types.includes("Files")) {
        return;
      }
      e.preventDefault();
      if (target) {
        setOver(true);
      } else {
        e.dataTransfer.dropEffect = "none";
      }
    },
    // Le passage d'un élément du volet à l'autre n'est pas une sortie.
    onDragLeave: (e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(false),
    onDrop: (e) => {
      setOver(false);
      const files = Array.from(e.dataTransfer.files);
      if (files.length === 0) {
        return;
      }
      e.preventDefault();
      if (target) {
        m.upload(target, files);
      }
    },
  };
}
