/**
 * Fenêtres de gestion sur `<dialog>` natif ouvert par `showModal()` : modales,
 * titrées (`aria-labelledby`), fermées par Échap (événement `close`). Le retour
 * du focus à l'élément qui les a ouvertes est fait par `useManager`.
 */
import React, { ReactElement, ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import type { Version } from "../api/media";
import { THEME } from "../platform-style";
import { joinPath, type FolderNode } from "../tree";
import { isEnglish, texts } from "./texts";

export const DIALOG_CSS = `
.dex-dialog{box-sizing:border-box;width:min(30rem,calc(100% - 32px));padding:16px 20px;border:0;border-radius:8px;background:#fff;color:inherit;font:inherit}
.dex-dialog::backdrop{background:rgba(0,0,0,.4)}
.dex-dialog h2{margin:0 0 12px;font-size:1.1em}
.dex-dialog label{display:block;margin:0 0 12px}
.dex-dialog input:not([type=file]){display:block;box-sizing:border-box;width:100%;margin-top:4px;padding:6px 8px;border:1px solid ${THEME.muted};border-radius:6px;font:inherit;color:inherit}
.dex-error{margin:-8px 0 12px;color:#A32D2D}
.dex-list{max-height:50vh;margin:0;padding:0;overflow:auto;list-style:none}
.dex-list li{padding:2px 0}
.dex-buttons{display:flex;justify-content:flex-end;gap:8px;margin-top:16px}
.dex-context{inset:auto;min-width:14rem;margin:0;padding:0;border:1px solid ${THEME.divider};border-radius:6px;background:#fff;color:inherit;font:inherit;box-shadow:0 4px 12px rgba(0,0,0,.15)}
.dex-context::backdrop{background:transparent}
.dex-context ul{padding:4px}
`;

function Modal({ title, onClose, children }: { title: string; onClose(): void; children: ReactNode }): ReactElement {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => ref.current?.showModal(), []);
  return (
    <dialog ref={ref} className="dex-dialog" aria-labelledby={titleId} onClose={onClose}>
      <h2 id={titleId}>{title}</h2>
      {children}
    </dialog>
  );
}

/** Commande d'un menu : libellé, action. */
export type Command = [string, () => void];

/**
 * Menu du clic droit, au point `at` de la fenêtre. `<dialog>` modal : il passe au-dessus de tout, n'est pas coupé par le
 * conteneur du bloc, et Échap le ferme.
 */
export function ContextMenu({ label, at, items, onClose }: { label: string; at: { x: number; y: number }; items: Command[]; onClose(): void }): ReactElement {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const menu = ref.current;
    if (!menu) {
      return;
    }
    menu.showModal();
    const { width, height } = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(0, Math.min(at.x, window.innerWidth - width))}px`;
    menu.style.top = `${Math.max(0, Math.min(at.y, window.innerHeight - height))}px`;
  }, []);
  return (
    // Un appui hors du menu vise le `<dialog>` lui-même : la liste le recouvre en entier.
    <dialog
      ref={ref}
      className="dex-context"
      aria-label={label}
      onClose={onClose}
      onPointerDown={(e) => e.target === e.currentTarget && onClose()}
      onContextMenu={(e) => e.preventDefault()}
    >
      <ul className="dex-list">
        {items.map(([item, action]) => (
          <li key={item}>
            <button
              type="button"
              className="dex-btn"
              onClick={() => {
                onClose();
                action();
              }}
            >
              {item}
            </button>
          </li>
        ))}
      </ul>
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
        <button type="button" className="dex-btn" onClick={onCancel}>
          {texts(lang).cancel}
        </button>
        <button type="submit" className={`dex-btn ${destructive ? "dex-danger" : "dex-primary"}`}>
          {confirmLabel}
        </button>
      </div>
    </form>
  </Modal>
);

/** Saisie d'un nom de dossier ; `validate` rend l'erreur à afficher sous le champ, qui garde alors saisie et focus. */
export function NameDialog({
  initial = "",
  onSubmit,
  validate,
  ...props
}: Omit<ConfirmProps, "onConfirm" | "destructive" | "children"> & { initial?: string; validate?(name: string): string | null; onSubmit(name: string): void }): ReactElement {
  const [name, setName] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const errorId = useId();
  const confirm = (): void => {
    const found = validate?.(name) ?? null;
    setError(found);
    if (found) {
      input.current?.focus();
    } else {
      onSubmit(name);
    }
  };
  return (
    <ConfirmDialog {...props} onConfirm={confirm}>
      <label>
        {texts(props.lang).folderName}
        <input
          ref={input}
          value={name}
          onChange={(e) => setName(e.target.value)}
          // Pas `required` : la bulle du navigateur passerait avant `validate`.
          aria-required
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
        />
      </label>
      {error && (
        <p id={errorId} role="alert" className="dex-error">
          {error}
        </p>
      )}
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
            <button type="button" className="dex-btn" onClick={() => onPick(folder)}>
              {folder.path.length > 0 ? joinPath(folder.path) : t.allFolders}
            </button>
          </li>
        ))}
      </ul>
      <div className="dex-buttons">
        <button type="button" className="dex-btn" onClick={onCancel}>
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
        <button type="button" className="dex-btn" onClick={onClose}>
          {t.close}
        </button>
      </div>
    </Modal>
  );
}
