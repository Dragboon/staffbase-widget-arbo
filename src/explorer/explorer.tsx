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

import React, { CSSProperties, ReactElement, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { findNode, joinPath, splitPath, type FolderTree } from "../tree";
import { TEXT_STYLE, THEME } from "../platform-style";
import { ACTIONS_CSS, FileActions, FolderActions, Toolbar, useDropZone, useManager } from "./actions";
import { FileRow, ROW, ROW_CSS, TILE, sortFiles } from "./file-row";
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

/** Survol et focus des boutons ; `background:none` ici et non en ligne, sinon le survol ne s'appliquerait pas. */
const EXPLORER_CSS = `
.dex-folder,.dex-crumb{background:none}
.dex-folder:hover,.dex-crumb:hover{background:${THEME.hover}}
.dex-folder:focus-visible,.dex-crumb:focus-visible{outline:2px solid ${THEME.link};outline-offset:-2px}
`;

const LIST: CSSProperties = { listStyle: "none", margin: 0, padding: 0 };

const BUTTON: CSSProperties = { border: 0, borderRadius: 6, font: "inherit", textAlign: "left", cursor: "pointer" };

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
  // Chemin absolu du dossier ouvert ; introuvable (premier rendu, dossier disparu) : la racine.
  const [path, setPath] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const headingRef = useRef<HTMLHeadingElement>(null);

  const data = tree.status === "ready" ? tree.data : null;
  const node = data && (findNode(data, path) ?? data.root);
  const files = useFiles(props.webUrl, node?.collection ?? null);
  const needle = query.trim().toLowerCase();
  const search = useSearch(props.webUrl, needle ? node : null);
  const m = useManager(props, tree, files);
  const drop = useDropZone(m, m.canManage && !needle ? (node?.collection ?? null) : null);

  const rootPath = splitPath(props.rootPath ?? "");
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

  const stateText = (state: LoadState<unknown>, empty: string | false): string =>
    state.status === "loading" ? t.loading : state.status === "error" ? t.error : empty || "";
  const message = !node
    ? stateText(tree, false)
    : needle
      ? stateText(search, hits.length === 0 && t.noResult)
      : stateText(files, node.children.length === 0 && fileList.length === 0 && t.empty);

  /** Ouvre un dossier puis place le focus sur son titre, pour les lecteurs d'écran et le clavier. */
  const open = (target: string[]): void => {
    flushSync(() => setPath(target));
    headingRef.current?.focus();
  };

  const rootLength = data?.root.path.length ?? 0;
  const crumbs = node ? Array.from({ length: node.path.length - rootLength + 1 }, (_, i) => node.path.slice(0, rootLength + i)) : [];

  return (
    <section style={TEXT_STYLE} data-testid="document-explorer">
      <style>{ROW_CSS + EXPLORER_CSS + ACTIONS_CSS}</style>
      {heading && <h3 style={{ margin: "0 0 8px", ...THEME.heading }}>{heading}</h3>}
      {node && (
        <>
          <nav aria-label={t.breadcrumb}>
            <ol style={{ ...LIST, display: "flex", flexWrap: "wrap", alignItems: "center", gap: "2px", marginBottom: "8px" }}>
              {crumbs.map((crumb, i) => {
                const label = i === 0 ? rootLabel : crumb[crumb.length - 1];
                return (
                  <li key={joinPath(crumb)} style={{ display: "flex", alignItems: "center", gap: "2px" }}>
                    {i > 0 && (
                      <span aria-hidden="true" style={{ color: THEME.muted }}>
                        ›
                      </span>
                    )}
                    {i === crumbs.length - 1 ? (
                      <h4 ref={headingRef} tabIndex={-1} aria-current="page" style={{ margin: 0, padding: "2px 6px", font: "inherit", fontWeight: 600 }}>
                        {label}
                      </h4>
                    ) : (
                      <button type="button" className="dex-crumb" onClick={() => open(crumb)} style={{ ...BUTTON, padding: "2px 6px", color: THEME.link }}>
                        {label}
                      </button>
                    )}
                  </li>
                );
              })}
            </ol>
          </nav>
          {m.canManage && <Toolbar m={m} node={node} isRoot={node.path.length === rootLength} />}
          <input
            type="search"
            aria-label={t.search}
            placeholder={t.search}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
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
          <ul {...drop} style={{ ...LIST, ...drop.style }}>
            {needle
              ? hits.map(({ file, folder }) => (
                  <FileRow key={`${folder}\n${file.id}`} file={file} path={folder} showDetails={showDetails} lang={props.pageLanguage} />
                ))
              : [
                  ...node.children.map((child) => (
                    <li key={`/${child.name}`} style={{ display: "flex", alignItems: "center", gap: "4px", borderBottom: `1px solid ${THEME.divider}` }}>
                      <button type="button" className="dex-folder" onClick={() => open(child.path)} style={{ ...ROW, ...BUTTON, width: "100%" }}>
                        <span style={{ ...TILE, display: "flex", alignItems: "center", justifyContent: "center", background: "#FAEEDA", color: "#854F0B" }}>
                          <FolderIcon />
                        </span>
                        <span style={{ flex: 1, minWidth: 0, wordBreak: "break-word" }}>{child.name}</span>
                        {child.collection && <span style={{ fontSize: "0.85em", color: THEME.muted }}>{t.files(child.collection.mediumCount)}</span>}
                      </button>
                      {m.canManage && child.collection && <FolderActions m={m} node={child} />}
                    </li>
                  )),
                  ...fileList.map((file) => (
                    <FileRow
                      key={file.id}
                      file={file}
                      showDetails={showDetails}
                      lang={props.pageLanguage}
                      actions={m.canManage && node.collection && !file.synthetic && <FileActions m={m} file={file} folder={node.collection} />}
                    />
                  )),
                ]}
          </ul>
        </>
      )}
      <p role="status" style={{ margin: 0, color: THEME.muted }}>
        {message}
        {m.notice && <> {m.notice}</>}
      </p>
      {m.dialog}
    </section>
  );
}
