/**
 * Fenêtres de gestion sur `<dialog>` natif ouvert par `showModal()` : modales,
 * titrées (`aria-labelledby`), fermées par Échap (événement `close`), et le
 * focus revient à l'élément qui les a ouvertes.
 */
import React, { ReactElement, ReactNode, useEffect, useId, useRef, useState } from "react";

import type { Version } from "../api/media";
import { THEME } from "../platform-style";
import { joinPath, type FolderNode } from "../tree";
import { isEnglish, texts } from "./texts";

export const DIALOG_CSS = `
.dex-button{padding:6px 12px;border:1px solid ${THEME.divider};border-radius:6px;background:none;font:inherit;color:inherit;cursor:pointer}
.dex-button:hover{background:${THEME.hover}}
.dex-button:disabled{opacity:.5;cursor:default}
.dex-button:focus-visible,.dex-button:has(:focus-visible){outline:2px solid ${THEME.link};outline-offset:1px}
.dex-primary,.dex-primary:hover{background:${THEME.link};border-color:transparent;color:#fff}
.dex-danger,.dex-danger:hover{background:#A32D2D;border-color:transparent;color:#fff}
.dex-dialog{box-sizing:border-box;width:min(30rem,calc(100% - 32px));padding:16px 20px;border:0;border-radius:8px;background:#fff;color:inherit;font:inherit}
.dex-dialog::backdrop{background:rgba(0,0,0,.4)}
.dex-dialog h2{margin:0 0 12px;font-size:1.1em}
.dex-dialog label{display:block;margin:0 0 12px}
.dex-dialog input:not([type=file]){display:block;box-sizing:border-box;width:100%;margin-top:4px;padding:6px 8px;border:1px solid ${THEME.muted};border-radius:6px;font:inherit;color:inherit}
.dex-list{max-height:50vh;margin:0;padding:0;overflow:auto;list-style:none}
.dex-list li{padding:2px 0}
.dex-list .dex-button{display:block;width:100%;text-align:left}
.dex-buttons{display:flex;justify-content:flex-end;gap:8px;margin-top:16px}
`;

function Modal({ title, onClose, children }: { title: string; onClose(): void; children: ReactNode }): ReactElement {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) {
      return;
    }
    // Racine du nœud et non `document` : dans la shadow root du bloc, document.activeElement serait l'hôte.
    const opener = (dialog.getRootNode() as Document | ShadowRoot).activeElement as HTMLElement | null;
    dialog.showModal();
    return () => opener?.focus();
  }, []);
  return (
    <dialog ref={ref} className="dex-dialog" aria-labelledby={titleId} onClose={onClose}>
      <h2 id={titleId}>{title}</h2>
      {children}
    </dialog>
  );
}

type ConfirmProps = {
  title: string;
  confirmLabel: string;
  destructive?: boolean;
  lang?: string;
  onConfirm(): void;
  onCancel(): void;
  children?: ReactNode;
};

/** Confirmation ; `children` : texte ou champs du formulaire. */
export const ConfirmDialog = ({ title, confirmLabel, destructive, lang, onConfirm, onCancel, children }: ConfirmProps): ReactElement => (
  <Modal title={title} onClose={onCancel}>
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onConfirm();
      }}
    >
      {children}
      <div className="dex-buttons">
        <button type="button" className="dex-button" onClick={onCancel}>
          {texts(lang).cancel}
        </button>
        <button type="submit" className={`dex-button ${destructive ? "dex-danger" : "dex-primary"}`}>
          {confirmLabel}
        </button>
      </div>
    </form>
  </Modal>
);

/** Saisie d'un nom de dossier. */
export function NameDialog({
  initial = "",
  onSubmit,
  ...props
}: Omit<ConfirmProps, "onConfirm" | "destructive" | "children"> & { initial?: string; onSubmit(name: string): void }): ReactElement {
  const [name, setName] = useState(initial);
  return (
    <ConfirmDialog {...props} onConfirm={() => onSubmit(name)}>
      <label>
        {texts(props.lang).folderName}
        <input value={name} onChange={(e) => setName(e.target.value)} required />
      </label>
    </ConfirmDialog>
  );
}

/** Choix d'un dossier cible, affiché par son chemin (« /RH/Contrats »). */
export function FolderPickerDialog({
  title,
  folders,
  lang,
  onPick,
  onCancel,
}: {
  title: string;
  folders: FolderNode[];
  lang?: string;
  onPick(folder: FolderNode): void;
  onCancel(): void;
}): ReactElement {
  const t = texts(lang);
  return (
    <Modal title={title} onClose={onCancel}>
      <ul className="dex-list">
        {folders.map((folder) => (
          <li key={joinPath(folder.path)}>
            <button type="button" className="dex-button" onClick={() => onPick(folder)}>
              {folder.path.length > 0 ? joinPath(folder.path) : t.allFolders}
            </button>
          </li>
        ))}
      </ul>
      <div className="dex-buttons">
        <button type="button" className="dex-button" onClick={onCancel}>
          {t.cancel}
        </button>
      </div>
    </Modal>
  );
}

const dateTime = (iso: string, lang?: string): string => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString(isEnglish(lang) ? "en" : "fr", { dateStyle: "medium", timeStyle: "short" });
};

/** Versions d'un fichier : date, note, version actuelle signalée. */
export function VersionsDialog({ title, versions, lang, onClose }: { title: string; versions: Version[]; lang?: string; onClose(): void }): ReactElement {
  const t = texts(lang);
  return (
    <Modal title={title} onClose={onClose}>
      <ol className="dex-list">
        {versions.map((version, i) => (
          <li key={i} style={{ padding: "6px 0", borderBottom: `1px solid ${THEME.divider}` }}>
            {dateTime(version.createdAt, lang)}
            {version.isCurrent && <strong> · {t.current}</strong>}
            {version.note && <span style={{ display: "block", color: THEME.muted }}>{version.note}</span>}
          </li>
        ))}
      </ol>
      <div className="dex-buttons">
        <button type="button" className="dex-button" onClick={onClose}>
          {t.close}
        </button>
      </div>
    </Modal>
  );
}
