import React from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { Explorer } from "./explorer";
import { addEntries, canManageFiles, getCollectionFiles, listCollections, removeEntries, updateCollection, type CollectionFile } from "../api/collections";
import { ApiError } from "../api/http";
import { deleteMedium, getUsage, getVersions, replaceMedium } from "../api/media";
import { moveFile, uploadFiles, type UploadReport } from "../operations/files";
import { createFolder, deleteFolder, OperationError, renameFolder } from "../operations/folders";
import type { CollectionSummary } from "../tree";

jest.mock("../api/collections");
jest.mock("../api/media");
jest.mock("../operations/files");
// OperationError réel : le composant le reconnaît par `instanceof` et lit `reason`.
jest.mock("../operations/folders", () => ({
  ...jest.requireActual("../operations/folders"),
  createFolder: jest.fn(),
  renameFolder: jest.fn(),
  deleteFolder: jest.fn(),
}));

const WEB_URL = "https://app.example.com";

const collection = (id: string, name: string, mediumCount = 0): CollectionSummary => ({ id, name, accessorIds: [], adminIds: [], mediumCount });

const file = (name: string): CollectionFile => ({
  id: name.replace(/\W/g, ""),
  name,
  url: `${WEB_URL}/api/media/${name}`,
  mimeType: null,
  size: null,
  date: null,
  thumbnail: null,
});

const RH = collection("rh", "/RH", 1);
const COLLECTIONS = [RH, collection("contrats", "/RH/Contrats"), collection("c2026", "/RH/Contrats/2026"), collection("finance", "/Finance")];

beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(listCollections).mockResolvedValue(COLLECTIONS);
  jest.mocked(getCollectionFiles).mockImplementation(async (_url, id) => ({ files: id === "rh" ? [file("Note.pdf")] : [], unrecognized: 0, sampleKeys: [] }));
  jest.mocked(canManageFiles).mockResolvedValue(true);
  // Écritures réussies par défaut, comme les vraies fonctions (promesses).
  jest.mocked(moveFile).mockResolvedValue(true);
  jest.mocked(addEntries).mockResolvedValue();
  jest.mocked(removeEntries).mockResolvedValue();
  jest.mocked(replaceMedium).mockResolvedValue();
  jest.mocked(deleteMedium).mockResolvedValue();
  jest.mocked(deleteFolder).mockResolvedValue();
});

/** Explorateur ouvert sur RH, droits de gestion chargés. */
async function openRh(): Promise<void> {
  render(<Explorer webUrl={WEB_URL} />);
  fireEvent.click(await screen.findByRole("button", { name: /^RH/ }));
  await screen.findByRole("link", { name: /^Note\.pdf/ });
  await screen.findByRole("button", { name: "Nouveau dossier" });
}

/** Choisit `item` dans le menu « Actions » de `name`. */
function choose(name: string, item: string): void {
  fireEvent.click(screen.getByRole("button", { name: `Actions sur ${name}` }));
  fireEvent.click(screen.getByRole("button", { name: item }));
}

const status = (): HTMLElement => screen.getByRole("status");

const labels = (dialog: HTMLElement): (string | null)[] => within(dialog).getAllByRole("button").map((b) => b.textContent);

describe("Management from the explorer", () => {
  it("shows no action without ACCESS_FILE_MANAGER, nor when the editor turned editing off", async () => {
    jest.mocked(canManageFiles).mockResolvedValue(false);
    const { unmount } = render(<Explorer webUrl={WEB_URL} />);
    await screen.findByRole("button", { name: /^RH/ });
    await waitFor(() => expect(canManageFiles).toHaveBeenCalledWith(WEB_URL));
    await act(async () => {});
    expect(screen.queryByRole("button", { name: "Nouveau dossier" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Actions/ })).toBeNull();
    unmount();

    jest.mocked(canManageFiles).mockClear().mockResolvedValue(true);
    render(<Explorer webUrl={WEB_URL} allowEdit="false" />);
    await screen.findByRole("button", { name: /^RH/ });
    await act(async () => {});
    expect(screen.queryByRole("button", { name: "Nouveau dossier" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Actions/ })).toBeNull();
    expect(screen.queryByRole("link", { name: "Gérer les droits dans Studio" })).toBeNull();
    expect(canManageFiles).not.toHaveBeenCalled();
  });

  it("offers « Nouveau dossier » at the root without a collection, but nothing on a folder the reader cannot see", async () => {
    jest.mocked(listCollections).mockResolvedValue([collection("contrats", "/RH/Contrats")]);
    render(<Explorer webUrl={WEB_URL} />);

    expect(await screen.findByRole("button", { name: "Nouveau dossier" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Déposer des fichiers")).toBeNull();
    expect(screen.queryByRole("button", { name: "Actions sur RH" })).toBeNull();
    const studio = screen.getByRole("link", { name: "Gérer les droits dans Studio" });
    expect(studio).toHaveAttribute("href", `${WEB_URL}/studio/filemanager/collections`);
    expect(studio).toHaveAttribute("target", "_blank");
    expect(studio).toHaveAttribute("rel", "noopener noreferrer");

    fireEvent.click(screen.getByRole("button", { name: "RH" }));
    expect(screen.getByRole("button", { name: "Actions sur Contrats" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Nouveau dossier" })).toBeNull();
    expect(screen.queryByLabelText("Déposer des fichiers")).toBeNull();
  });

  it("creates a folder in the current folder, then reloads the folders", async () => {
    jest.mocked(listCollections).mockResolvedValue([RH]);
    jest.mocked(createFolder).mockResolvedValue(collection("contrats", "/RH/Contrats"));
    await openRh();

    fireEvent.click(screen.getByRole("button", { name: "Nouveau dossier" }));
    const dialog = screen.getByRole("dialog", { name: "Nouveau dossier" });
    fireEvent.change(within(dialog).getByLabelText("Nom du dossier"), { target: { value: "Contrats" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Créer" }));

    // Chargement, relecture avant la création, rechargement.
    await waitFor(() => expect(listCollections).toHaveBeenCalledTimes(3));
    expect(createFolder).toHaveBeenCalledWith(WEB_URL, expect.objectContaining({ root: expect.anything() }), expect.objectContaining({ path: ["RH"] }), "Contrats");
    expect(status()).toHaveTextContent("Dossier « /RH/Contrats » créé.");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("lists the pages using a file before deleting it, and « Annuler » deletes nothing", async () => {
    jest
      .mocked(getUsage)
      .mockResolvedValueOnce({ pages: [{ title: "Accueil", link: `${WEB_URL}/content/page/accueil` }, { title: "", link: null }], partial: false })
      .mockResolvedValueOnce({ pages: [], partial: true });
    await openRh();
    const actions = screen.getByRole("button", { name: "Actions sur Note.pdf" });

    choose("Note.pdf", "Supprimer de la plateforme");
    let dialog = await screen.findByRole("dialog", { name: "Supprimer « Note.pdf » de la plateforme ?" });
    expect(within(dialog).getByRole("link", { name: "Accueil" })).toHaveAttribute("href", `${WEB_URL}/content/page/accueil`);
    expect(within(dialog).getAllByRole("listitem")[1]).toHaveTextContent("Page sans titre");
    fireEvent.click(within(dialog).getByRole("button", { name: "Annuler" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(actions).toHaveFocus();
    expect(deleteMedium).not.toHaveBeenCalled();

    // Liste partielle : ne jamais affirmer qu'aucune page n'utilise le fichier.
    choose("Note.pdf", "Supprimer de la plateforme");
    dialog = await screen.findByRole("dialog", { name: "Supprimer « Note.pdf » de la plateforme ?" });
    expect(dialog).toHaveTextContent("La liste des pages est peut-être incomplète.");
    expect(dialog).not.toHaveTextContent("Aucune page n'utilise ce fichier.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Supprimer" }));
    await waitFor(() => expect(status()).toHaveTextContent("Fichier supprimé."));
    expect(deleteMedium).toHaveBeenCalledWith(WEB_URL, "Notepdf");
    expect(getUsage).toHaveBeenCalledWith(WEB_URL, "Notepdf");
    expect(listCollections).toHaveBeenCalledTimes(2);
  });

  it("disables every « Actions » while a file's pages are read, and never reuses the button of a replaced dialog", async () => {
    jest.mocked(getCollectionFiles).mockResolvedValue({ files: [file("Note.pdf"), file("Autre.pdf")], unrecognized: 0, sampleKeys: [] });
    let answer: (pages: Awaited<ReturnType<typeof getUsage>>) => void = () => {};
    jest.mocked(getUsage).mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    await openRh();

    choose("Note.pdf", "Supprimer de la plateforme");
    expect(screen.getByRole("button", { name: "Actions sur Autre.pdf" })).toBeDisabled();
    await act(async () => answer({ pages: [], partial: false }));
    const destroy = within(screen.getByRole("dialog", { name: "Supprimer « Note.pdf » de la plateforme ?" })).getByRole("button", { name: "Supprimer" });
    expect(screen.getByRole("button", { name: "Actions sur Autre.pdf" })).toBeEnabled();

    choose("Autre.pdf", "Retirer du dossier");
    const dialog = screen.getByRole("dialog", { name: "Retirer « Autre.pdf » de ce dossier ?" });
    expect(destroy).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Retirer" }));
    await waitFor(() => expect(status()).toHaveTextContent("Fichier retiré du dossier."));
    expect(removeEntries).toHaveBeenCalledWith(WEB_URL, "rh", ["Autrepdf"]);
    expect(deleteMedium).not.toHaveBeenCalled();
  });

  it("reports a rename stopped half-way and retries it with the same paths on the reloaded folders", async () => {
    jest
      .mocked(renameFolder)
      .mockResolvedValueOnce({ done: 1, failed: { name: "/RH/Contrats/2026", error: new ApiError(500, "HTTP 500") }, skipped: 1 })
      .mockResolvedValueOnce({ done: 2, failed: null, skipped: 0 });
    await openRh();

    choose("Contrats", "Renommer");
    const dialog = screen.getByRole("dialog", { name: "Renommer « Contrats »" });
    const input = within(dialog).getByLabelText("Nom du dossier");
    expect(input).toHaveValue("Contrats");
    fireEvent.change(input, { target: { value: " Accords " } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Renommer" }));

    const retry = await screen.findByRole("button", { name: "Réessayer" });
    expect(status()).toHaveTextContent("1 dossier renommé sur 3. Échec sur « /RH/Contrats/2026 ».");
    expect(renameFolder).toHaveBeenCalledWith(WEB_URL, expect.anything(), ["RH", "Contrats"], ["RH", "Accords"]);
    await waitFor(() => expect(listCollections).toHaveBeenCalledTimes(3));

    fireEvent.click(retry);
    await waitFor(() => expect(status()).toHaveTextContent("2 dossiers renommés."));
    expect(renameFolder).toHaveBeenCalledTimes(2);
    expect(renameFolder).toHaveBeenLastCalledWith(WEB_URL, expect.anything(), ["RH", "Contrats"], ["RH", "Accords"]);
    const [first, second] = jest.mocked(renameFolder).mock.calls;
    expect(second[1]).not.toBe(first[1]);
    expect(listCollections).toHaveBeenCalledTimes(5);
  });

  it("renames with the rights read again just before, not those of the displayed folders", async () => {
    jest.mocked(renameFolder).mockImplementation(jest.requireActual<typeof import("../operations/folders")>("../operations/folders").renameFolder);
    await openRh();
    // Droits changés dans Studio depuis l'affichage de l'arbre.
    jest.mocked(listCollections).mockResolvedValueOnce([RH, { ...collection("contrats", "/RH/Contrats"), accessorIds: ["g2"], adminIds: ["a2"] }]);

    choose("Contrats", "Renommer");
    const dialog = screen.getByRole("dialog", { name: "Renommer « Contrats »" });
    fireEvent.change(within(dialog).getByLabelText("Nom du dossier"), { target: { value: "Accords" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Renommer" }));

    await waitFor(() => expect(status()).toHaveTextContent("1 dossier renommé."));
    expect(updateCollection).toHaveBeenCalledTimes(1);
    expect(updateCollection).toHaveBeenCalledWith(WEB_URL, "contrats", { name: "/RH/Accords", accessorIds: ["g2"], adminIds: ["a2"] });
  });

  it("moves a folder to a folder picked outside itself and its current parent", async () => {
    jest.mocked(renameFolder).mockResolvedValue({ done: 2, failed: null, skipped: 0 });
    await openRh();

    choose("Contrats", "Déplacer");
    const dialog = screen.getByRole("dialog", { name: "Déplacer « Contrats » vers…" });
    expect(labels(dialog)).toEqual(["Tous les dossiers", "/Finance", "Annuler"]);
    fireEvent.click(within(dialog).getByRole("button", { name: "/Finance" }));

    await waitFor(() => expect(status()).toHaveTextContent("2 dossiers renommés."));
    expect(renameFolder).toHaveBeenCalledWith(WEB_URL, expect.anything(), ["RH", "Contrats"], ["Finance", "Contrats"]);
  });

  it("uploads the chosen or dropped files into the folder and names the ones that failed", async () => {
    let finish: (report: UploadReport) => void = () => {};
    jest.mocked(uploadFiles).mockImplementation((_url, _folder, _files, onProgress) => {
      onProgress?.(1, 2);
      return new Promise((resolve) => (finish = resolve));
    });
    await openRh();
    const a = new File(["a"], "a.pdf");
    const b = new File(["b"], "b.pdf");

    fireEvent.change(screen.getByLabelText("Déposer des fichiers"), { target: { files: [a, b] } });
    await waitFor(() => expect(status()).toHaveTextContent("Dépôt 1 / 2…"));
    expect(uploadFiles).toHaveBeenCalledWith(WEB_URL, RH, [a, b], expect.any(Function));
    expect(screen.getByRole("button", { name: "Nouveau dossier" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Actions sur Note.pdf" })).toBeDisabled();

    await act(async () => finish({ added: ["m1"], failed: [{ name: "b.pdf", error: new ApiError(500, "HTTP 500") }] }));
    expect(status()).toHaveTextContent("1 fichier déposé. Échec du dépôt : b.pdf.");
    expect(screen.getByRole("button", { name: "Nouveau dossier" })).toBeEnabled();

    jest.mocked(uploadFiles).mockResolvedValue({ added: ["m2"], failed: [] });
    fireEvent.drop(screen.getByRole("link", { name: /^Note\.pdf/ }).closest("ul") as HTMLElement, { dataTransfer: { files: [a] } });
    await waitFor(() => expect(status()).toHaveTextContent("1 fichier déposé."));
    expect(uploadFiles).toHaveBeenLastCalledWith(WEB_URL, RH, [a], expect.any(Function));
  });

  it("explains a refused deletion: folder not empty, or no right on the folder (403)", async () => {
    jest
      .mocked(deleteFolder)
      .mockRejectedValueOnce(new OperationError("not-empty"))
      .mockRejectedValueOnce(new ApiError(403, "HTTP 403"));
    await openRh();

    choose("Contrats", "Supprimer");
    fireEvent.click(within(screen.getByRole("dialog", { name: "Supprimer le dossier « Contrats » ?" })).getByRole("button", { name: "Supprimer" }));
    await waitFor(() => expect(status()).toHaveTextContent("Le dossier n'est pas vide : supprimez d'abord ses fichiers et sous-dossiers."));
    expect(deleteFolder).toHaveBeenCalledWith(WEB_URL, expect.objectContaining({ path: ["RH", "Contrats"] }));

    choose("Contrats", "Supprimer");
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Supprimer" }));
    await waitFor(() => expect(status()).toHaveTextContent("Vous n'avez pas le droit de modifier ce dossier."));
    // Rechargé après chaque échec aussi.
    await waitFor(() => expect(listCollections).toHaveBeenCalledTimes(3));
  });

  it("reloads after a failed operation too, and says when a moved file was copied but not removed from its folder", async () => {
    jest.mocked(moveFile).mockResolvedValueOnce(false);
    jest.mocked(addEntries).mockRejectedValueOnce(new ApiError(500, "HTTP 500"));
    await openRh();

    choose("Note.pdf", "Déplacer");
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "/Finance" }));
    await waitFor(() => expect(status()).toHaveTextContent("Copié vers « /Finance », mais pas retiré de « /RH »."));

    choose("Note.pdf", "Copier vers");
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "/Finance" }));
    await waitFor(() => expect(status()).toHaveTextContent("L'opération a échoué."));
    await waitFor(() => expect(listCollections).toHaveBeenCalledTimes(3));
    expect(getCollectionFiles).toHaveBeenCalledTimes(3);
  });

  it("offers no action on a file listed without an id of its own", async () => {
    const noId: CollectionFile = { ...file("Sans id.pdf"), id: "entry-1", synthetic: true };
    jest.mocked(getCollectionFiles).mockResolvedValue({ files: [file("Note.pdf"), noId], unrecognized: 0, sampleKeys: [] });
    await openRh();

    expect(screen.getByRole("link", { name: /^Sans id\.pdf/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Actions sur Note.pdf" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Actions sur Sans id.pdf" })).toBeNull();
  });

  it("moves, copies and removes a file, adds a version and shows its history", async () => {
    jest.mocked(getVersions).mockResolvedValue([
      { createdAt: "2026-12-01T09:30:00Z", accessorId: "u1", note: "Correction", isCurrent: true },
      { createdAt: "2026-11-02T09:30:00Z", accessorId: "u1", note: "", isCurrent: false },
    ]);
    await openRh();

    choose("Note.pdf", "Déplacer");
    let dialog = screen.getByRole("dialog", { name: "Déplacer « Note.pdf » vers…" });
    expect(labels(dialog)).toEqual(["/Finance", "/RH/Contrats", "/RH/Contrats/2026", "Annuler"]);
    fireEvent.click(within(dialog).getByRole("button", { name: "/Finance" }));
    await waitFor(() => expect(status()).toHaveTextContent("Fichier déplacé vers « /Finance »."));
    expect(moveFile).toHaveBeenCalledWith(WEB_URL, "Notepdf", "rh", "finance");

    choose("Note.pdf", "Copier vers");
    fireEvent.click(within(screen.getByRole("dialog", { name: "Copier « Note.pdf » vers…" })).getByRole("button", { name: "/RH/Contrats" }));
    await waitFor(() => expect(status()).toHaveTextContent("Fichier copié vers « /RH/Contrats »."));
    expect(addEntries).toHaveBeenCalledWith(WEB_URL, "contrats", ["Notepdf"]);

    choose("Note.pdf", "Retirer du dossier");
    fireEvent.click(within(screen.getByRole("dialog", { name: "Retirer « Note.pdf » de ce dossier ?" })).getByRole("button", { name: "Retirer" }));
    await waitFor(() => expect(status()).toHaveTextContent("Fichier retiré du dossier."));
    expect(removeEntries).toHaveBeenCalledWith(WEB_URL, "rh", ["Notepdf"]);

    choose("Note.pdf", "Nouvelle version");
    dialog = screen.getByRole("dialog", { name: "Nouvelle version de « Note.pdf »" });
    const v2 = new File(["v2"], "Note.pdf");
    fireEvent.change(within(dialog).getByLabelText("Fichier"), { target: { files: [v2] } });
    fireEvent.change(within(dialog).getByLabelText("Note"), { target: { value: "Correction" } });
    // Envoi direct du formulaire : jsdom valide le champ fichier `required` sur sa propre liste, que fireEvent ne remplit pas.
    fireEvent.submit(within(dialog).getByRole("button", { name: "Enregistrer" }).closest("form") as HTMLFormElement);
    await waitFor(() => expect(status()).toHaveTextContent("Nouvelle version enregistrée."));
    expect(replaceMedium).toHaveBeenCalledWith(WEB_URL, "Notepdf", v2, "Correction");

    choose("Note.pdf", "Historique");
    dialog = await screen.findByRole("dialog", { name: "Historique de « Note.pdf »" });
    expect(getVersions).toHaveBeenCalledWith(WEB_URL, "Notepdf");
    const versions = within(dialog).getAllByRole("listitem");
    expect(versions).toHaveLength(2);
    expect(versions[0]).toHaveTextContent("Correction");
    expect(versions[0]).toHaveTextContent("version actuelle");
    expect(versions[1]).not.toHaveTextContent("version actuelle");
    fireEvent.click(within(dialog).getByRole("button", { name: "Fermer" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(listCollections).toHaveBeenCalledTimes(5);
  });
});
