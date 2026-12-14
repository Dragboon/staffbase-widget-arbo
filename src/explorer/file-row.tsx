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

/** Affichage d'un fichier, copié de widget-collection (`collection-widget.tsx`), classes renommées en `dex-`. */

import React, { CSSProperties, ReactElement, ReactNode, useState } from "react";

import type { CollectionFile } from "../api/collections";
import { THEME } from "../platform-style";
import { isEnglish, texts } from "./texts";

/** Taille lisible : 532 o, 14 Ko, 2,3 Mo (Ko = 1024 octets, comme l'explorateur Windows). */
export function formatSize(bytes: number | null, lang?: string): string | null {
  if (bytes === null || bytes < 0) {
    return null;
  }
  const units = isEnglish(lang) ? ["B", "KB", "MB", "GB"] : ["o", "Ko", "Mo", "Go"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  const digits = unit === 0 || value >= 10 ? 0 : 1;
  return `${value.toLocaleString(isEnglish(lang) ? "en" : "fr", { maximumFractionDigits: digits })} ${units[unit]}`;
}

/** Date courte dans la langue de la page : 30 juil. 2026, Jul 30, 2026. */
export function formatDate(date: string | null, lang?: string): string | null {
  const parsed = date ? new Date(date) : null;
  if (!parsed || Number.isNaN(parsed.getTime())) {
    return null;
  }
  return parsed.toLocaleDateString(isEnglish(lang) ? "en" : "fr", { day: "numeric", month: "short", year: "numeric" });
}

const MIME_LABELS: Record<string, string> = {
  "application/pdf": "PDF",
  "application/msword": "DOC",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "DOCX",
  "application/vnd.ms-excel": "XLS",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "XLSX",
  "application/vnd.ms-powerpoint": "PPT",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "PPTX",
  "application/zip": "ZIP",
  "text/csv": "CSV",
  "text/plain": "TXT",
};

/** Type court affiché : extension du nom, sinon déduit du type MIME. */
export function fileTypeLabel(file: Pick<CollectionFile, "name" | "mimeType">): string | null {
  const ext = /\.([A-Za-z0-9]{1,5})$/.exec(file.name);
  if (ext) {
    return ext[1].toUpperCase();
  }
  if (file.mimeType) {
    const known = MIME_LABELS[file.mimeType.toLowerCase()];
    if (known) {
      return known;
    }
    const sub = /^[a-z]+\/([a-z0-9]+)$/i.exec(file.mimeType);
    if (sub) {
      return sub[1].toUpperCase();
    }
  }
  return null;
}

export type FileKind = "pdf" | "text" | "sheet" | "slides" | "image" | "media" | "other";

const KIND_BY_TYPE: Record<string, FileKind> = {
  PDF: "pdf",
  DOC: "text",
  DOCX: "text",
  ODT: "text",
  RTF: "text",
  TXT: "text",
  XLS: "sheet",
  XLSX: "sheet",
  ODS: "sheet",
  CSV: "sheet",
  PPT: "slides",
  PPTX: "slides",
  ODP: "slides",
  KEY: "slides",
};

/** Famille du fichier, qui donne la couleur de sa tuile de type. */
export function fileKind(file: Pick<CollectionFile, "name" | "mimeType">): FileKind {
  const byType = KIND_BY_TYPE[fileTypeLabel(file) ?? ""];
  if (byType) {
    return byType;
  }
  const mime = (file.mimeType ?? "").toLowerCase();
  if (mime.startsWith("image/")) {
    return "image";
  }
  return mime.startsWith("video/") || mime.startsWith("audio/") ? "media" : "other";
}

/** Tuile de type : fond pâle et texte foncé de la même teinte (contraste supérieur à 4,5:1). */
const KIND_COLORS: Record<FileKind, [string, string]> = {
  pdf: ["#FCEBEB", "#A32D2D"],
  text: ["#E6F1FB", "#185FA5"],
  sheet: ["#EAF3DE", "#3B6D11"],
  slides: ["#FAECE7", "#993C1D"],
  image: ["#EEEDFE", "#534AB7"],
  media: ["#FBEAF0", "#993556"],
  other: ["#F1EFE8", "#5F5E5A"],
};

export function sortFiles(files: CollectionFile[], sort?: string): CollectionFile[] {
  const copy = [...files];
  if (sort === "none") {
    return copy;
  }
  if (sort === "recent") {
    return copy.sort((a, b) => (b.date ? Date.parse(b.date) : 0) - (a.date ? Date.parse(a.date) : 0));
  }
  return copy.sort((a, b) => a.name.localeCompare(b.name, "fr", { numeric: true, sensitivity: "base" }));
}

const FileIcon = (): ReactElement => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
    <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" strokeLinejoin="round" />
    <path d="M14 3v5h5" strokeLinejoin="round" />
  </svg>
);

const DownloadIcon = (): ReactElement => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.75"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M12 4v11" />
    <path d="m7 10 5 5 5-5" />
    <path d="M5 20h14" />
  </svg>
);

/**
 * Survol et focus, impossibles en style inline. Classes préfixées `dex-` :
 * la feuille est rendue dans la shadow root du bloc et ne vise rien d'autre.
 */
export const ROW_CSS = `
.dex-open .dex-name{text-decoration:${THEME.linkDecoration}}
.dex-open:hover .dex-name,.dex-open:focus-visible .dex-name{text-decoration:underline}
.dex-open:hover,.dex-download:hover{background:${THEME.hover}}
.dex-download{display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;min-width:32px;min-height:32px}
.dex-open:focus-visible,.dex-download:focus-visible{outline:2px solid ${THEME.link};outline-offset:-2px}
`;

export const TILE: CSSProperties = { width: 36, height: 36, borderRadius: 6, flex: "0 0 auto" };

/** Miniature pour une image, sinon tuile colorée portant le type (PDF, XLSX…). */
export const FileThumb = ({ file }: { file: CollectionFile }): ReactElement => {
  const [failed, setFailed] = useState(false);
  const kind = fileKind(file);
  if (file.thumbnail && kind === "image" && !failed) {
    // Pas glissable : Chrome donne une image glissée pour un fichier, et le volet la déposerait.
    return <img src={file.thumbnail} alt="" loading="lazy" draggable={false} onError={() => setFailed(true)} style={{ ...TILE, objectFit: "cover" }} />;
  }
  const [background, color] = KIND_COLORS[kind];
  return (
    <span
      aria-hidden="true"
      style={{ ...TILE, display: "flex", alignItems: "center", justifyContent: "center", background, color, fontSize: "10px", fontWeight: 700, lineHeight: 1 }}
    >
      {fileTypeLabel(file) ?? <FileIcon />}
    </span>
  );
};

/** Toute la ligne ouvre le fichier ; le bouton à droite le télécharge. */
export const ROW: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: "12px",
  flex: 1,
  minWidth: 0,
  padding: "8px 6px",
  borderRadius: 6,
  color: "inherit",
  textDecoration: "none",
};

const SMALL: CSSProperties = { display: "block", fontSize: "0.85em", color: THEME.muted };

export type FileRowProps = {
  file: CollectionFile;
  showDetails: boolean;
  lang?: string;
  /** Boutons de gestion, rendus avant le bouton de téléchargement. */
  actions?: ReactNode;
  /** Dossier du fichier, affiché sous son nom (résultats de recherche). */
  path?: string;
};

export const FileRow = ({ file, showDetails, lang, actions, path }: FileRowProps): ReactElement => {
  const t = texts(lang);
  const details = showDetails ? [formatSize(file.size, lang), formatDate(file.date, lang)].filter(Boolean).join(" · ") : "";
  const content = (
    <>
      <FileThumb file={file} />
      <span style={{ minWidth: 0 }}>
        <span className="dex-name" style={{ display: "block", wordBreak: "break-word", color: file.url ? THEME.link : undefined }}>
          {file.name}
        </span>
        {path && <span style={SMALL}>{path}</span>}
        {details && <span style={SMALL}>{details}</span>}
      </span>
    </>
  );
  return (
    <li style={{ display: "flex", alignItems: "center", gap: "4px", borderBottom: `1px solid ${THEME.divider}` }}>
      {file.url ? (
        <a className="dex-open" href={file.url} target="_blank" rel="noopener noreferrer" style={ROW}>
          {content}
          <span className="dex-hidden"> {t.newTab}</span>
        </a>
      ) : (
        <div style={ROW}>{content}</div>
      )}
      {actions}
      {/* download : les fichiers sont servis en `inline` ; l'attribut n'agit que sur la même origine, ce qui est le cas des URL de la plateforme */}
      {file.url && (
        <a
          className="dex-download"
          href={file.url}
          download
          aria-label={t.download(file.name)}
          title={t.download(file.name)}
          style={{ flex: "0 0 auto", padding: "10px", lineHeight: 0, borderRadius: 6, color: THEME.muted }}
        >
          <DownloadIcon />
        </a>
      )}
    </li>
  );
};
