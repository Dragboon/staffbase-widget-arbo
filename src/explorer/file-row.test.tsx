import React from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";

import { FileRow, fileKind, fileTypeLabel, formatDate, formatSize, sortFiles } from "./file-row";
import type { CollectionFile } from "../api/collections";

const f = (name: string, date: string | null = null, extra: Partial<CollectionFile> = {}): CollectionFile => ({
  id: name,
  name,
  url: null,
  mimeType: null,
  size: null,
  date,
  thumbnail: null,
  ...extra,
});

describe("helpers (copiés de widget-collection)", () => {
  it("formats sizes", () => {
    expect(formatSize(null)).toBeNull();
    expect(formatSize(532)).toBe("532 o");
    expect(formatSize(1536)).toBe("1,5 Ko");
    expect(formatSize(5 * 1024 * 1024, "en")).toBe("5 MB");
  });
  it("formats dates in the page language", () => {
    expect(formatDate("2026-07-30T12:00:00Z")).toBe("30 juil. 2026");
    expect(formatDate("2026-07-30T12:00:00Z", "en")).toBe("Jul 30, 2026");
    expect(formatDate(null)).toBeNull();
  });
  it("labels file types", () => {
    expect(fileTypeLabel({ name: "a.pdf", mimeType: null })).toBe("PDF");
    expect(fileTypeLabel({ name: "sans extension", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" })).toBe("DOCX");
    expect(fileTypeLabel({ name: "x", mimeType: null })).toBeNull();
  });
  it("groups files by kind for the type tile", () => {
    expect(fileKind({ name: "a.pdf", mimeType: null })).toBe("pdf");
    expect(fileKind({ name: "b.xlsx", mimeType: null })).toBe("sheet");
    expect(fileKind({ name: "c.png", mimeType: "image/png" })).toBe("image");
    expect(fileKind({ name: "d", mimeType: null })).toBe("other");
  });
  it("sorts by name (natural order), by date or keeps API order", () => {
    const files = [f("Doc 10.pdf", "2026-01-01"), f("doc 2.pdf", "2026-03-01"), f("Annexe.pdf", null)];
    expect(sortFiles(files).map((x) => x.name)).toEqual(["Annexe.pdf", "doc 2.pdf", "Doc 10.pdf"]);
    expect(sortFiles(files, "recent").map((x) => x.name)).toEqual(["doc 2.pdf", "Doc 10.pdf", "Annexe.pdf"]);
    expect(sortFiles(files, "none")).toEqual(files);
  });
});

const renderRow = (props: React.ComponentProps<typeof FileRow>) =>
  render(
    <ul>
      <FileRow {...props} />
    </ul>,
  );

describe("FileRow", () => {
  it("opens a file from the whole row and offers a separate download", () => {
    const file = f("Note.pdf", "2026-11-02T12:00:00Z", { url: "https://app.example.com/api/media/n.pdf", mimeType: "application/pdf", size: 2048 });
    renderRow({ file, showDetails: true });
    const open = screen.getByRole("link", { name: /^Note\.pdf/ });
    expect(open).toHaveAttribute("href", file.url);
    expect(open).toHaveAttribute("target", "_blank");
    expect(within(open).getByText("PDF")).toBeInTheDocument();
    expect(within(open).getByText("2 Ko · 2 nov. 2026")).toBeInTheDocument();
    const download = screen.getByRole("link", { name: "Télécharger Note.pdf" });
    expect(download).toHaveAttribute("href", file.url);
    expect(download).toHaveAttribute("download");
  });

  it("tells that a file opens in a new tab", () => {
    renderRow({ file: f("Note.pdf", null, { url: "https://app.example.com/n.pdf" }), showDetails: false });
    const open = screen.getByRole("link", { name: /\(nouvel onglet\)$/ });
    expect(open).toHaveAttribute("target", "_blank");
    expect(within(open).getByText("(nouvel onglet)")).toHaveClass("dex-hidden");
  });

  it("shows the image thumbnail, and the type tile if it fails to load", () => {
    const image = f("photo.png", null, { url: "https://app.example.com/p.png", mimeType: "image/png", thumbnail: "https://app.example.com/t.png" });
    const { container } = renderRow({ file: image, showDetails: true });
    const thumb = container.querySelector("img") as HTMLImageElement;
    expect(thumb).toHaveAttribute("src", "https://app.example.com/t.png");
    // Chrome donne une image glissée pour un fichier : lâchée sur le volet, elle serait déposée.
    expect(thumb).toHaveAttribute("draggable", "false");
    fireEvent.error(thumb);
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText("PNG")).toBeInTheDocument();
  });

  it("renders the actions before the download button and the folder path under the name", () => {
    const file = f("Contrat-type.pdf", null, { url: "https://app.example.com/c.pdf" });
    renderRow({ file, showDetails: false, path: "/RH/Contrats", actions: <button type="button">Actions</button>, lang: "en" });
    const actions = screen.getByRole("button", { name: "Actions" });
    const download = screen.getByRole("link", { name: "Download Contrat-type.pdf" });
    expect(actions.compareDocumentPosition(download) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(screen.getByRole("link", { name: /^Contrat-type\.pdf/ })).getByText("/RH/Contrats")).toBeInTheDocument();
  });
});
