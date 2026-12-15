/**
 * Fenêtre des droits d'un dossier, sur le modèle de « Partager la collection » dans Studio. Studio y masque la personne
 * connectée ; ici elle figure dans la liste, qui est donc la même pour tous.
 */
import React, { ReactElement, useEffect, useId, useRef, useState } from "react";

import type { Accessor } from "../api/accessors";
import type { Access, Rights } from "../operations/rights";
import { THEME } from "../platform-style";
import { ConfirmDialog } from "./dialogs";
import { texts, type Texts } from "./texts";

export const RIGHTS_CSS = `
.dex-access{min-width:0;margin:0 0 12px;padding:0;border:0}
.dex-access legend{margin:0 0 4px;padding:0;font-weight:600}
.dex-dialog .dex-access label{display:flex;align-items:center;gap:8px;margin:0;padding:4px 0;cursor:pointer}
.dex-dialog .dex-check{display:flex;align-items:center;gap:8px;margin:0 0 12px;cursor:pointer}
.dex-dialog .dex-access input[type=radio],.dex-dialog .dex-check input{display:inline-block;width:auto;margin:0;accent-color:${THEME.link}}
.dex-dialog .dex-access input[type=search]{margin:4px 0}
.dex-chips{display:flex;flex-wrap:wrap;gap:4px;margin:4px 0;padding:0;list-style:none}
.dex-chips li{display:inline-flex;align-items:center;padding-left:10px;border:1px solid ${THEME.divider};border-radius:6px}
.dex-chips li:not(:has(button)){min-height:32px;padding-right:10px}
.dex-chips .dex-btn{border:0!important;padding:0!important}
.dex-access .dex-list{max-height:10rem}
`;

type Search = (query: string, signal: AbortSignal) => Promise<Accessor[]>;

/** Choix de ceux qui voient, ou gèrent, le dossier. */
function AccessField({
  label,
  value,
  userId,
  t,
  search,
  onChange,
}: {
  label: string;
  value: Access;
  userId: string;
  t: Texts;
  search: Search;
  onChange(value: Access): void;
}): ReactElement {
  const group = useId();
  // Déjà dans la liste à l'ouverture, la personne connectée ne peut pas s'en retirer : elle perdrait la main sur le dossier.
  const [keepsSelf] = useState(() => value.people.some((p) => p.id === userId));
  const nameOf = ({ id, title }: Accessor): string => (id === userId ? t.you(title) : title || t.unknownAccessor);
  const [query, setQuery] = useState("");
  // `null` : rien de cherché ; sinon résultats, ou message.
  const [found, setFound] = useState<Accessor[] | string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const needle = query.trim();

  useEffect(() => {
    setFound(needle ? t.loading : null);
    if (!needle) {
      return;
    }
    const controller = new AbortController();
    const settle = (result: Accessor[] | string): void => {
      if (!controller.signal.aborted) setFound(result);
    };
    // Une recherche par pause de frappe, pas par lettre.
    const timer = setTimeout(() => void search(needle, controller.signal).then(settle, () => settle(t.failed)), 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [needle]);

  // Le bouton actionné disparaît : le focus revient à la recherche.
  const setPeople = (people: Accessor[]): void => {
    onChange({ ...value, people });
    input.current?.focus();
  };
  const choices = Array.isArray(found) ? found.filter((a) => !value.people.some((p) => p.id === a.id)) : [];
  return (
    <fieldset className="dex-access">
      <legend>{label}</legend>
      {(["all", "selected"] as const).map((mode) => (
        <label key={mode}>
          <input type="radio" name={group} checked={value.mode === mode} onChange={() => onChange({ ...value, mode })} />
          {t.access[mode]}
        </label>
      ))}
      {value.mode === "selected" && (
        <>
          <ul className="dex-chips">
            {value.people.map((person) => (
              <li key={person.id}>
                {nameOf(person)}
                {!(keepsSelf && person.id === userId) && (
                  <button
                    type="button"
                    className="dex-btn"
                    aria-label={t.removeAccessor(nameOf(person))}
                    onClick={() => setPeople(value.people.filter((p) => p !== person))}
                  >
                    <span aria-hidden="true">×</span>
                  </button>
                )}
              </li>
            ))}
          </ul>
          <input
            ref={input}
            type="search"
            aria-label={t.addAccessor}
            placeholder={t.addAccessor}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            // Entrée enregistrerait la fenêtre.
            onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
          />
          <ul className="dex-list">
            {choices.map((person) => (
              <li key={person.id}>
                <button
                  type="button"
                  className="dex-btn"
                  onClick={() => {
                    setQuery("");
                    setPeople([...value.people, person]);
                  }}
                >
                  {nameOf(person)}
                  {person.group && <span style={{ marginLeft: 8, color: THEME.muted }}>{t.group}</span>}
                </button>
              </li>
            ))}
          </ul>
          <div role="status" style={{ color: THEME.muted }}>
            {typeof found === "string" ? found : found && choices.length === 0 && t.noAccessor}
          </div>
        </>
      )}
    </fieldset>
  );
}

export function RightsDialog({
  title,
  rights,
  subfolders,
  lang,
  search,
  onSubmit,
  onCancel,
}: {
  title: string;
  rights: Rights & { userId: string };
  /** Le dossier a des sous-dossiers : propose de leur recopier les droits. */
  subfolders: boolean;
  lang?: string;
  search: Search;
  onSubmit(rights: Rights, withSubfolders: boolean): void;
  onCancel(): void;
}): ReactElement {
  const t = texts(lang);
  const [{ view, manage }, setRights] = useState<Rights>(rights);
  const [error, setError] = useState(false);
  const [below, setBelow] = useState(true);
  const confirm = (): void => {
    if ([view, manage].some((a) => a.mode === "selected" && a.people.length === 0)) {
      setError(true);
    } else {
      onSubmit({ view, manage }, subfolders && below);
    }
  };
  return (
    <ConfirmDialog title={title} confirmLabel={t.save} lang={lang} onConfirm={confirm} onCancel={onCancel}>
      <AccessField label={t.view} value={view} userId={rights.userId} t={t} search={search} onChange={(v) => setRights({ view: v, manage })} />
      <AccessField label={t.manage} value={manage} userId={rights.userId} t={t} search={search} onChange={(v) => setRights({ view, manage: v })} />
      {subfolders && (
        <label className="dex-check">
          <input type="checkbox" checked={below} onChange={(e) => setBelow(e.target.checked)} />
          {t.applyBelow}
        </label>
      )}
      <p style={{ color: THEME.muted }}>{t.rightsNote}</p>
      {error && (
        <p role="alert" className="dex-error">
          {t.emptySelection}
        </p>
      )}
    </ConfirmDialog>
  );
}
