import React, { KeyboardEvent, MouseEvent, ReactElement, useId, useRef, useState } from "react";

import { THEME } from "../platform-style";
import { descendants, findNode, FolderNode, FolderTree, joinPath, samePath } from "../tree";

/** Clés des dossiers dépliés : `joinPath(chemin)`, la racine est « / ». */
export type Expanded = ReadonlySet<string>;

const prefixes = (path: string[]): string[][] => path.map((_, i) => path.slice(0, i));

export function withAncestors(expanded: Expanded, path: string[]): Set<string> {
  return new Set([...expanded, ...prefixes(path).map(joinPath), joinPath(path)]);
}

export function remap(expanded: Expanded, from: string[], to: string[]): Set<string> {
  const f = joinPath(from);
  return new Set([...expanded].map((k) => (k === f || k.startsWith(f + "/") ? joinPath(to) + k.slice(f.length) : k)));
}

export function prune(expanded: Expanded, tree: FolderTree): Set<string> {
  const keys = new Set(descendants(tree.root).map((n) => joinPath(n.path)));
  return new Set([...expanded].filter((k) => keys.has(k)));
}

export function nearestNode(tree: FolderTree, path: string[]): FolderNode {
  for (let n = path.length; n >= 0; n--) {
    const node = findNode(tree, path.slice(0, n));
    if (node) return node;
  }
  return tree.root;
}

export const TREE_CSS = `
.dex-tree,.dex-tree ul{list-style:none;margin:0;padding:0}
.dex-tree ul{padding-left:12px}
.dex-tree li{outline:none}
.dex-tree-row{display:flex;align-items:flex-start;padding:6px 4px 6px 0;border-radius:6px;cursor:pointer;word-break:break-word}
.dex-tree-row:hover{background:${THEME.hover}}
.dex-tree-chevron{flex:none;box-sizing:border-box;width:32px;min-height:32px;margin:-6px 0;padding:6px 0;text-align:center;color:${THEME.muted}}
li[aria-selected="true"]>.dex-tree-row{color:${THEME.link};font-weight:600}
li:focus-visible>.dex-tree-row{outline:2px solid ${THEME.link};outline-offset:-2px}
`;

export type FolderTreeProps = {
  root: FolderNode;
  rootLabel: string;
  label: string;
  openPath: string[];
  expanded: Expanded;
  onOpen(path: string[]): void;
  onToggle(path: string[]): void;
  /** Clic droit sur la ligne d'un dossier, ou touche Menu sur le dossier focalisé. */
  onMenu?(node: FolderNode, e: MouseEvent): void;
};

type Row = { node: FolderNode; level: number; key: string };

export function FolderTreeView({ root, rootLabel, label, openPath, expanded, onOpen, onToggle, onMenu }: FolderTreeProps): ReactElement {
  const id = useId();
  const items = useRef(new Map<string, HTMLElement>());
  const openKey = joinPath(openPath);
  const [focusKey, setFocusKey] = useState(openKey);
  const [seenOpenKey, setSeenOpenKey] = useState(openKey);
  if (seenOpenKey !== openKey) {
    setSeenOpenKey(openKey);
    setFocusKey(openKey);
  }

  const rows: Row[] = [];
  const walk = (node: FolderNode, level: number) => {
    const key = joinPath(node.path);
    rows.push({ node, level, key });
    if (expanded.has(key)) node.children.forEach((c) => walk(c, level + 1));
  };
  walk(root, 1);

  // Le focus est sur un dossier replié ou disparu : l'arrêt de tabulation passe à son plus proche ancêtre visible.
  const visible = new Set(rows.map((r) => r.key));
  const focusPath = rows.find((r) => r.key === focusKey)?.node.path ?? focusKey.split("/").filter(Boolean);
  let tabKey = joinPath(root.path);
  for (let n = focusPath.length; n >= root.path.length; n--) {
    if (visible.has(joinPath(focusPath.slice(0, n)))) {
      tabKey = joinPath(focusPath.slice(0, n));
      break;
    }
  }

  const focus = (key: string | undefined) => {
    if (key === undefined) return;
    setFocusKey(key);
    items.current.get(key)?.focus();
  };

  const onKeyDown = (e: KeyboardEvent, row: Row) => {
    // Avec Alt, Ctrl ou Cmd, la touche est un raccourci du navigateur (Alt+← : page précédente).
    if (e.target !== e.currentTarget || e.altKey || e.ctrlKey || e.metaKey) return;
    const i = rows.findIndex((r) => r.key === row.key);
    const hasChildren = row.node.children.length > 0;
    const isExpanded = expanded.has(row.key);
    const handled = () => e.preventDefault();
    switch (e.key) {
      case "ArrowDown": handled(); focus(rows[i + 1]?.key); break;
      case "ArrowUp": handled(); focus(rows[i - 1]?.key); break;
      case "Home": handled(); focus(rows[0].key); break;
      case "End": handled(); focus(rows[rows.length - 1].key); break;
      case "ArrowRight":
        handled();
        if (!hasChildren) break;
        if (!isExpanded) onToggle(row.node.path);
        else focus(rows[i + 1]?.key);
        break;
      case "ArrowLeft":
        handled();
        if (hasChildren && isExpanded) onToggle(row.node.path);
        else if (row.level > 1) focus(joinPath(row.node.path.slice(0, -1)));
        break;
      case "Enter":
      case " ":
        handled();
        onOpen(row.node.path);
        break;
    }
  };

  const render = (node: FolderNode, level: number): ReactElement => {
    const key = joinPath(node.path);
    const hasChildren = node.children.length > 0;
    const isExpanded = expanded.has(key);
    const row: Row = { node, level, key };
    const labelId = `${id}-${encodeURIComponent(key)}`; // un id ne peut pas contenir d'espace
    return (
      <li
        key={key}
        ref={(el) => {
          if (el) items.current.set(key, el);
          else items.current.delete(key);
        }}
        role="treeitem"
        aria-level={level}
        aria-selected={samePath(node.path, openPath)}
        aria-expanded={hasChildren ? isExpanded : undefined}
        aria-labelledby={labelId}
        tabIndex={key === tabKey ? 0 : -1}
        onKeyDown={(e) => onKeyDown(e, row)}
        onFocus={(e) => e.target === e.currentTarget && setFocusKey(key)}
        // Au clavier, l'événement vise le dossier focalisé ; à la souris, sa ligne. Les dossiers parents, qu'il traverse, l'ignorent.
        onContextMenu={(e) => e.target === e.currentTarget && onMenu?.(node, e)}
      >
        <div className="dex-tree-row" onClick={() => onOpen(node.path)} onContextMenu={(e) => onMenu?.(node, e)}>
          <span
            className="dex-tree-chevron"
            aria-hidden="true"
            // Sans sous-dossier, la place du chevron ouvre le dossier comme le reste de la ligne.
            onClick={(e) => {
              if (!hasChildren) return;
              e.stopPropagation();
              onToggle(node.path);
            }}
          >
            {hasChildren ? (isExpanded ? "▾" : "▸") : ""}
          </span>
          <span id={labelId}>{level === 1 ? rootLabel : node.name}</span>
        </div>
        {hasChildren && isExpanded && <ul role="group">{node.children.map((c) => render(c, level + 1))}</ul>}
      </li>
    );
  };

  return (
    <ul role="tree" aria-label={label} className="dex-tree">
      {render(root, 1)}
    </ul>
  );
}
