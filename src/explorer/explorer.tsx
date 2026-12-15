/*!
 * Copyright 2026, Staffbase SE and contributors.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import React, { CSSProperties, ReactElement, RefObject, useEffect, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { joinPath, samePath, splitPath, type FolderTree } from "../tree";
import { TEXT_STYLE, THEME } from "../platform-style";
import { ACTIONS_CSS, FileActions, openFolderMenu, Toolbar, useDropZone, useManager } from "./actions";
import { FileRow, ROW_CSS, TILE, sortFiles } from "./file-row";
import { FolderTreeView, nearestNode, prune, remap, TREE_CSS, withAncestors, type Expanded } from "./folder-tree";
import { BUTTON_CSS } from "./styles";
import { texts } from "./texts";
import { useFiles, useSearch, useTree, type LoadState, type Loaded } from "./use-explorer";

export type ExplorerProps = {
  webUrl?: string;
  rootPath?: string;
  heading?: string;
  sort?: string;
  showDetails?: string;
  allowEdit?: string;
  pageLanguage?: string;
};

/** Titre à afficher : saisi, sinon libellé de la racine ; "-" pour aucun titre (comme widget-collection). */
export const resolveHeading = (heading: string | undefined, rootLabel: string): string | null => {
  const typed = (heading ?? "").trim();
  if (typed === "-") {
    return null;
  }
  return typed !== "" ? typed : rootLabel;
};

/**
 * Focus des boutons de dossier ; forme large : arbre et contenu côte à côte, chacun défile de son côté
 * (`position:relative` : les textes masqués, absolus, restent dans la zone qui défile).
 */
const EXPLORER_CSS = `
.dex-folder:focus-visible,.dex-crumb:focus-visible{outline-offset:-2px}
.dex-panes{display:flex;height:500px}
.dex-side{flex:0 0 250px;box-sizing:border-box;overflow:auto;padding-right:8px;border-right:1px solid ${THEME.divider}}
.dex-panes>.dex-main{position:relative;flex:1;min-width:0;overflow:auto;padding-left:12px}
.dex-panel{margin-top:4px;padding:4px;border:1px solid ${THEME.divider};border-radius:6px}
`;

export const NARROW_WIDTH = 600;

/** Vrai si le bloc observé est plus étroit que `NARROW_WIDTH` ; sans `ResizeObserver` (jsdom), forme large. */
export function useNarrow(ref: RefObject<HTMLElement | null>): boolean {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    if (!ref.current || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => setNarrow(entry.contentRect.width < NARROW_WIDTH));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [ref]);
  return narrow;
}

const LIST: CSSProperties = { listStyle: "none", margin: 0, padding: 0 };

const FolderIcon = (): ReactElement => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden="true">
    <path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
  </svg>
);

/** L'explorateur pour les lecteurs : il charge lui-même l'arbre. */
export function Explorer(props: ExplorerProps): ReactElement {
  const tree = useTree(props.webUrl, props.rootPath);
  return <ExplorerView {...props} tree={tree} />;
}

/** Rendu à partir d'un arbre déjà chargé (partagé avec l'aperçu éditeur). */
export function ExplorerView({ tree, ...props }: ExplorerProps & { tree: Loaded<FolderTree> }): ReactElement {
  const t = texts(props.pageLanguage);
  const rootPath = splitPath(props.rootPath ?? "");
  // `path` : chemin absolu du dossier ouvert ; introuvable (premier rendu, dossier disparu) : son plus proche parent présent.
  // `query` : la recherche dans ce dossier, vidée quand un autre s'ouvre.
  const [{ path, query }, setView] = useState<{ path: string[]; query: string }>({ path: [], query: "" });
  // Racine dépliée au départ ; sa clé est son chemin, « /RH » si un dossier racine est réglé dans Studio.
  const [expanded, setExpanded] = useState<Expanded>(() => withAncestors(new Set(), rootPath));
  const [panel, setPanel] = useState(false);
  const sectionRef = useRef<HTMLElement>(null);
  const mainRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const narrow = useNarrow(sectionRef);

  const data = tree.status === "ready" ? tree.data : null;
  const node = data && nearestNode(data, path);
  useEffect(() => {
    if (data) setExpanded((e) => prune(e, data));
  }, [data]);
  const files = useFiles(props.webUrl, node?.collection ?? null);
  const needle = query.trim().toLowerCase();
  const search = useSearch(props.webUrl, needle ? node : null);
  // Mises à jour par fonction : l'opération finit après d'autres rendus, le dossier ouvert a pu changer entre-temps.
  const m = useManager(
    props,
    tree,
    files,
    {
      follow: (from, to) => {
        setView((v) => {
          if (!samePath(v.path.slice(0, from.length), from)) return v;
          return to ? { ...v, path: [...to, ...v.path.slice(from.length)] } : { path: from.slice(0, -1), query: "" };
        });
        // Renommé ou déplacé, il reste visible dans l'arbre : ses nouveaux parents se déplient.
        if (to) setExpanded((e) => withAncestors(remap(e, from, to), to));
      },
      expand: (target) => setExpanded((e) => withAncestors(e, target)),
    },
    headingRef,
  );
  // Forme étroite : le message d'opération est amené à l'écran. Après l'effet de `useManager`, qui rend le focus à une
  // ligne parfois loin en dessous : c'est le message qui reste visible.
  useEffect(() => {
    if (narrow && m.notice) statusRef.current?.scrollIntoView({ block: "nearest" });
  }, [m.notice]);
  const drop = useDropZone(m, !needle && node && node.path.length > 0 && m.manages(node) ? node : null);

  const rootLabel = rootPath[rootPath.length - 1] ?? t.allFolders;
  const heading = resolveHeading(props.heading, rootLabel);
  const showDetails = props.showDetails !== "false";
  const fileList = files.status === "ready" ? sortFiles(files.data, props.sort) : [];
  const hits =
    search.status === "ready"
      ? search.data.flatMap((group) =>
          sortFiles(
            group.files.filter((f) => f.name.toLowerCase().includes(needle)),
            props.sort,
          ).map((file) => ({ file, folder: joinPath(group.path) })),
        )
      : [];

  const state: LoadState<unknown> = !node ? tree : needle ? search : files;
  const failed = state.status === "error";
  // À la place de la liste : chargement, dossier vide, recherche sans résultat.
  const placeholder =
    state.status === "loading"
      ? t.loading
      : failed || !node
        ? ""
        : needle
          ? hits.length === 0 && t.noResult
          : node.children.length === 0 && fileList.length === 0 && t.empty;

  /**
   * Ouvre un dossier depuis son début, le déplie avec ses parents, vide la recherche et replie le volet ; `focusTitle` : focus
   * sur son titre, pour les lecteurs d'écran et le clavier (pas depuis l'arbre en forme large, où il reste).
   */
  const open = (target: string[], focusTitle = true): void => {
    flushSync(() => {
      setView({ path: target, query: "" });
      setExpanded((e) => withAncestors(e, target));
      setPanel(false);
    });
    if (mainRef.current) mainRef.current.scrollTop = 0;
    if (focusTitle) headingRef.current?.focus();
  };
  const toggle = (target: string[]): void =>
    setExpanded((e) => {
      const next = new Set(e);
      const key = joinPath(target);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  // Volet ouvert : le focus va à l'arrêt de tabulation de l'arbre, le dossier ouvert.
  const togglePanel = (): void => {
    flushSync(() => setPanel(!panel));
    if (!panel) panelRef.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus();
  };
  const closePanel = (): void => {
    setPanel(false);
    toggleRef.current?.focus();
  };

  const rootLength = data?.root.path.length ?? 0;
  const crumbs = node ? Array.from({ length: node.path.length - rootLength + 1 }, (_, i) => node.path.slice(0, rootLength + i)) : [];
  const where = node ? node.path.slice(rootLength).join(" › ") || rootLabel : "";
  const name = node && node.path.length > rootLength ? node.name : rootLabel;
  // Annonces (objectifs 2 et 8) : contenu du dossier ouvert ; en recherche, nombre de résultats (zéro : « Aucun fichier trouvé. » le dit).
  const announce = !node
    ? ""
    : needle
      ? search.status === "ready" && hits.length > 0 && t.found(hits.length)
      : files.status === "ready" && t.summary(name, node.children.length, fileList.length);
  const treeView = data && node && (
    <FolderTreeView
      root={data.root}
      rootLabel={rootLabel}
      label={t.folders}
      openPath={node.path}
      expanded={expanded}
      onOpen={(p) => open(p, narrow)}
      onToggle={toggle}
      onMenu={(target, e) => openFolderMenu(m, target, target === data.root, e)}
    />
  );
  // Titre du dossier ouvert, cible du focus : dernier élément du fil d'Ariane en forme large, seul en forme étroite.
  const title = node && (
    <h4 ref={headingRef} tabIndex={-1} aria-current={narrow ? undefined : "page"} style={{ margin: 0, padding: "2px 6px", font: "inherit", fontWeight: 600 }}>
      {name}
    </h4>
  );
  // Zone d'annonce et messages d'opération : sous les volets en forme large, au-dessus de la recherche en forme étroite.
  const status = (
    <p ref={statusRef} role="status" style={{ margin: narrow ? "0 0 8px" : 0, color: THEME.muted }}>
      {failed && t.error}
      {placeholder && <span className="dex-hidden">{placeholder}</span>}
      {announce && <span className="dex-hidden"> {announce}</span>}
      {m.notice && <> {m.notice}</>}
    </p>
  );

  return (
    <section ref={sectionRef} className="dex" style={TEXT_STYLE} data-testid="document-explorer">
      <style>{BUTTON_CSS + ROW_CSS + TREE_CSS + EXPLORER_CSS + ACTIONS_CSS}</style>
      {heading && <h3 style={{ margin: "0 0 8px", ...THEME.heading }}>{heading}</h3>}
      <div className={node && !narrow ? "dex-panes" : undefined}>
        {!narrow && treeView && <div className="dex-side">{treeView}</div>}
        {/* Forme étroite, quand il y a des menus : deux fois le plus grand et un bouton, pour qu'un menu tienne toujours d'un côté. */}
        <div ref={mainRef} {...drop} style={{ minHeight: narrow && m.canManage ? "30rem" : undefined }}>
          {narrow && node && (
            <div style={{ marginBottom: 8 }}>
              <button
                ref={toggleRef}
                type="button"
                className="dex-btn"
                aria-expanded={panel}
                aria-controls={panelId}
                aria-label={t.chooseFolder(where)}
                onClick={togglePanel}
                style={{ gap: 8 }}
              >
                <FolderIcon />
                {where}
                <span aria-hidden="true">▾</span>
              </button>
              {panel && (
                <div ref={panelRef} id={panelId} className="dex-panel" onKeyDown={(e) => e.key === "Escape" && closePanel()}>
                  {treeView}
                </div>
              )}
            </div>
          )}
          {node && (
            <>
              {narrow ? (
                <div style={{ marginBottom: 8 }}>{title}</div>
              ) : (
                <nav aria-label={t.breadcrumb}>
                  <ol style={{ ...LIST, display: "flex", flexWrap: "wrap", alignItems: "center", gap: "2px", marginBottom: "8px" }}>
                    {crumbs.map((crumb, i) => (
                      <li key={joinPath(crumb)} style={{ display: "flex", alignItems: "center", gap: "2px" }}>
                        {i > 0 && (
                          <span aria-hidden="true" style={{ color: THEME.muted }}>
                            ›
                          </span>
                        )}
                        {i === crumbs.length - 1 ? (
                          title
                        ) : (
                          <button type="button" className="dex-btn dex-crumb" onClick={() => open(crumb)}>
                            {i === 0 ? rootLabel : crumb[crumb.length - 1]}
                          </button>
                        )}
                      </li>
                    ))}
                  </ol>
                </nav>
              )}
              {/* Une barre par dossier : après un renommage ou une suppression, le bouton d'avant n'existe plus et le focus va au titre. */}
              {m.manages(node) && <Toolbar key={joinPath(node.path)} m={m} node={node} isRoot={node.path.length === rootLength} />}
            </>
          )}
          {narrow && status}
          {node && (
            <>
              <input
                type="search"
                aria-label={t.search}
                placeholder={t.search}
                value={query}
                onChange={({ target: { value } }) => setView((v) => ({ ...v, query: value }))}
                style={{
                  display: "block",
                  width: "100%",
                  boxSizing: "border-box",
                  margin: "0 0 8px",
                  padding: "8px 10px",
                  border: `1px solid ${THEME.muted}`,
                  borderRadius: 6,
                  font: "inherit",
                  color: "inherit",
                  background: "transparent",
                }}
              />
              <ul aria-busy={m.busy} style={LIST}>
                {needle
                  ? hits.map(({ file, folder }) => (
                      <FileRow key={`${folder}\n${file.id}`} file={file} path={folder} showDetails={showDetails} lang={props.pageLanguage} />
                    ))
                  : [
                      ...node.children.map((child) => (
                        <li
                          key={`/${child.name}`}
                          onContextMenu={(e) => openFolderMenu(m, child, false, e)}
                          style={{ display: "flex", alignItems: "center", gap: "4px", borderBottom: `1px solid ${THEME.divider}` }}
                        >
                          <button type="button" className="dex-btn dex-folder" onClick={() => open(child.path)}>
                            <span className="dex-hidden">{t.folder} </span>
                            <span style={{ ...TILE, display: "flex", alignItems: "center", justifyContent: "center", background: "#FAEEDA", color: "#854F0B" }}>
                              <FolderIcon />
                            </span>
                            <span style={{ flex: 1, minWidth: 0, wordBreak: "break-word" }}>{child.name}</span>
                            {child.collection && <span style={{ fontSize: "0.85em", color: THEME.muted }}>{t.files(child.collection.mediumCount)}</span>}
                          </button>
                        </li>
                      )),
                      ...fileList.map((file) => (
                        <FileRow
                          key={file.id}
                          file={file}
                          showDetails={showDetails}
                          lang={props.pageLanguage}
                          actions={m.manages(node) && node.collection && !file.synthetic && <FileActions m={m} file={file} folder={node.collection} />}
                        />
                      )),
                    ]}
              </ul>
            </>
          )}
          {/* Muet : la zone d'annonce le dit. */}
          {placeholder && (
            <p aria-hidden="true" style={{ margin: "8px 6px", color: THEME.muted }}>
              {placeholder}
            </p>
          )}
        </div>
      </div>
      {!narrow && status}
      {m.dialog}
    </section>
  );
}
