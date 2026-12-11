/*!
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

import React, { ReactElement } from "react";

import { ExplorerProps, ExplorerView } from "./explorer/explorer";
import { useTree } from "./explorer/use-explorer";
import { descendants, joinPath, splitPath, type FolderTree } from "./tree";

/**
 * Explication affichée sous l'aperçu, pour l'éditeur uniquement : ce que
 * l'arbre contient et ce qui cloche. Les lecteurs ne voient jamais ce texte.
 */
export function diagnostic(tree: FolderTree, rootPath: string): string {
  const root = splitPath(rootPath);
  const parts: string[] = [];
  if (tree.root.children.length === 0 && root.length === 0) {
    parts.push("Aucune collection dont le nom commence par « / ».");
  } else if (tree.root.children.length === 0 && !tree.root.collection) {
    parts.push(`Aucun dossier « ${joinPath(root)} » visible.`);
  } else {
    parts.push(`${descendants(tree.root).length - 1} dossier(s) visible(s) sous « ${joinPath(root)} ».`);
  }
  if (tree.duplicates.length > 0) {
    const paths = new Set(tree.duplicates.map((d) => joinPath(splitPath(d.name))));
    parts.push(`Même chemin pour plusieurs collections : ${[...paths].join(", ")}.`);
  }
  return parts.join(" ");
}

export const EditorPreview = (props: ExplorerProps): ReactElement => {
  const tree = useTree(props.webUrl, props.rootPath);
  return (
    <div data-testid="document-explorer-editor-preview" style={{ padding: "10px 12px", border: "1px dashed currentColor", borderRadius: "6px" }}>
      <ExplorerView {...props} allowEdit="false" tree={tree} />
      {tree.status === "ready" && (
        <div style={{ fontSize: "0.85em", opacity: 0.65, marginTop: "6px" }}>
          {diagnostic(tree.data, props.rootPath ?? "")} Ce texte n'est visible que dans l'éditeur.
        </div>
      )}
    </div>
  );
};
