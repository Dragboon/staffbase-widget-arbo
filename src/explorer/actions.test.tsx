import React from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { Explorer } from "./explorer";
import { getIdentity, searchAccessors, type Accessor } from "../api/accessors";
import { addEntries, canManageFiles, getCollectionFiles, listAllCollections, listCollections, removeEntries, updateCollection, type CollectionFile } from "../api/collections";
import { ApiError } from "../api/http";
import { deleteMedium, getUsage, getVersions, replaceMedium } from "../api/media";
import { moveFile, uploadFiles, type UploadReport } from "../operations/files";
import { createFolder, deleteFolder, ensureFolder, OperationError, renameFolder } from "../operations/folders";
import { readRights, saveRights } from "../operations/rights";
import { joinPath, type CollectionSummary } from "../tree";
import { expectNeutralButtons } from "../../test/neutral-buttons";

jest.mock("../api/accessors");
jest.mock("../api/collections");
jest.mock("../api/media");
jest.mock("../operations/files");
jest.mock("../operations/rights");
// OperationError réel : le composant le reconnaît par `instanceof` et lit `reason`.
jest.mock("../operations/folders", () => ({
  ...jest.requireActual("../operations/folders"),
  createFolder: jest.fn(),
  ensureFolder: jest.fn(),
  renameFolder: jest.fn(),
  deleteFolder: jest.fn(),
}));

const WEB_URL = "https://app.example.com";

/** Dossier géré par la personne connectée, « moi ». */
const collection = (id: string, name: string, mediumCount = 0): CollectionSummary => ({ id, name, accessorIds: [], adminIds: ["moi"], mediumCount });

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
  jest.mocked(getIdentity).mockResolvedValue({ userId: "moi", everyoneId: "tous", admin: false, groupIds: [] });
  // Parents absents : manquants, pas illisibles.
  jest.mocked(listAllCollections).mockResolvedValue([]);
  // Dossier présent : rendu tel quel ; manquant : recréé à son chemin.
  jest.mocked(ensureFolder).mockImplementation(async (_url, node) => ({ folder: node.collection ?? collection("neuf", joinPath(node.path)), restored: !node.collection }));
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
  fireEvent.click(await screen.findByRole("button", { name: /^Dossier RH/ }));
  await screen.findByRole("link", { name: /^Note\.pdf/ });
  await screen.findByRole("button", { name: "Nouveau sous-dossier" });
}

/** Choisit `item` dans le menu « Actions » de `name`. */
function choose(name: string, item: string): void {
  fireEvent.click(screen.getByRole("button", { name: `Actions sur ${name}` }));
  fireEvent.click(screen.getByRole("button", { name: item }));
}

/** Choisit `item` dans le menu « Dossier » du dossier ouvert `name`. */
function chooseOnFolder(name: string, item: string): void {
  fireEvent.click(screen.getByRole("button", { name: `Dossier « ${name} » : actions` }));
  fireEvent.click(screen.getByRole("button", { name: item }));
}

/** Ouvre le sous-dossier `name` depuis la liste. */
const openRow = (name: string): boolean => fireEvent.click(screen.getByRole("button", { name: new RegExp(`^Dossier ${name}`) }));

const treeitem = (name: string): HTMLElement => screen.getByRole("treeitem", { name });

/** Commandes présentes dans la barre du dossier ouvert. */
const commands = (): string[] =>
  [
    screen.queryByLabelText("Déposer des fichiers") && "Déposer des fichiers",
    screen.queryByRole("button", { name: "Nouveau sous-dossier" }) && "Nouveau sous-dossier",
    screen.queryByRole("button", { name: "Nouveau dossier" }) && "Nouveau dossier",
    screen.queryByRole("button", { name: /^Dossier « .* » : actions$/ }) && "Dossier",
    screen.queryByRole("link", { name: "Gérer les droits dans Studio" }) && "Studio",
  ].filter((c): c is string => typeof c === "string");

const status = (): HTMLElement => screen.getByRole("status");

const labels = (dialog: HTMLElement): (string | null)[] => within(dialog).getAllByRole("button").map((b) => b.textContent);

describe("Management from the explorer", () => {
  it("shows no action without ACCESS_FILE_MANAGER, nor when the editor turned editing off", async () => {
    jest.mocked(canManageFiles).mockResolvedValue(false);
    const { unmount } = render(<Explorer webUrl={WEB_URL} />);
    await screen.findByRole("button", { name: /^Dossier RH/ });
    await waitFor(() => expect(canManageFiles).toHaveBeenCalledWith(WEB_URL));
    await act(async () => {});
    expect(screen.queryByRole("button", { name: "Nouveau dossier" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Actions/ })).toBeNull();
    unmount();

    jest.mocked(canManageFiles).mockClear().mockResolvedValue(true);
    render(<Explorer webUrl={WEB_URL} allowEdit="false" />);
    await screen.findByRole("button", { name: /^Dossier RH/ });
    await act(async () => {});
    expect(screen.queryByRole("button", { name: "Nouveau dossier" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Actions/ })).toBeNull();
    expect(screen.queryByRole("link", { name: "Gérer les droits dans Studio" })).toBeNull();
    expect(canManageFiles).not.toHaveBeenCalled();
  });

  describe("commands limited to those who manage the folder", () => {
    const by = (c: CollectionSummary, ...adminIds: string[]): CollectionSummary => ({ ...c, adminIds });
    const row = (name: string): HTMLElement => screen.getByRole("button", { name: new RegExp(`^Dossier ${name}`) });

    it("offers only reading on a folder managed by others: no toolbar, no file menu, no drop, the browser's own menu", async () => {
      jest.mocked(listCollections).mockResolvedValue([by(RH, "autre"), by(collection("contrats", "/RH/Contrats"), "autre"), collection("finance", "/Finance")]);
      render(<Explorer webUrl={WEB_URL} />);
      // Tout en haut, « Nouveau dossier » reste offert à qui a accès aux Fichiers.
      await screen.findByRole("button", { name: "Nouveau dossier" });
      fireEvent.click(row("RH"));
      await screen.findByRole("link", { name: /^Note\.pdf/ });
      expect(screen.queryByRole("button", { name: "Nouveau sous-dossier" })).toBeNull();
      expect(screen.queryByLabelText("Déposer des fichiers")).toBeNull();
      expect(screen.queryByRole("link", { name: "Gérer les droits dans Studio" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Actions sur Note.pdf" })).toBeNull();
      expect(fireEvent.contextMenu(row("Contrats"))).toBe(true);
      expect(screen.queryByRole("dialog")).toBeNull();
      fireEvent.drop(document.querySelector(".dex-main") as Element, { dataTransfer: { files: [new File(["a"], "a.pdf")], types: ["Files"] } });
      await act(async () => {});
      expect(uploadFiles).not.toHaveBeenCalled();
    });

    it.each([
      { who: "one of their groups", adminIds: ["g1"], identity: { groupIds: ["g1"] } },
      { who: "all users", adminIds: ["tous"], identity: {} },
      { who: "the administration right", adminIds: ["autre"], identity: { admin: true } },
    ])("counts as managing through $who, as Studio does", async ({ adminIds, identity }) => {
      jest.mocked(getIdentity).mockResolvedValue({ userId: "moi", everyoneId: "tous", admin: false, groupIds: [], ...identity });
      jest.mocked(listCollections).mockResolvedValue([by(RH, ...adminIds)]);
      await openRh();
      expect(screen.getByRole("button", { name: "Actions sur Note.pdf" })).toBeInTheDocument();
    });

    it("judges a missing folder by the closest folder above it", async () => {
      jest.mocked(listCollections).mockResolvedValue([by(RH, "autre"), collection("c2026", "/RH/Contrats/2026"), collection("a2026", "/Achats/2026")]);
      render(<Explorer webUrl={WEB_URL} />);
      await screen.findByRole("button", { name: "Nouveau dossier" });
      fireEvent.contextMenu(row("Achats"));
      expect(screen.getByRole("dialog", { name: "Dossier « Achats » : actions" })).toBeInTheDocument();
      fireEvent(screen.getByRole("dialog"), new Event("close"));
      fireEvent.click(row("RH"));
      await screen.findByRole("button", { name: /^Dossier Contrats/ });
      expect(fireEvent.contextMenu(row("Contrats"))).toBe(true);
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("only offers destinations the person manages", async () => {
      jest.mocked(listCollections).mockResolvedValue([RH, by(collection("contrats", "/RH/Contrats"), "autre"), collection("finance", "/Finance")]);
      await openRh();
      choose("Note.pdf", "Déplacer");
      expect(labels(screen.getByRole("dialog"))).toEqual(["/Finance", "Annuler"]);
      fireEvent.click(screen.getByRole("button", { name: "Annuler" }));
      fireEvent.click(within(treeitem("Finance")).getByText("Finance"));
      await screen.findByRole("button", { name: "Dossier « Finance » : actions" });
      chooseOnFolder("Finance", "Déplacer");
      expect(labels(screen.getByRole("dialog"))).not.toContain("/RH/Contrats");
      expect(labels(screen.getByRole("dialog"))).toContain("/RH");
    });

    it("offers nothing when the person cannot be identified", async () => {
      jest.mocked(getIdentity).mockRejectedValue(new ApiError(500, "no"));
      render(<Explorer webUrl={WEB_URL} />);
      await screen.findByRole("button", { name: /^Dossier RH/ });
      await waitFor(() => expect(getIdentity).toHaveBeenCalled());
      await act(async () => {});
      expect(screen.queryByRole("button", { name: "Nouveau dossier" })).toBeNull();
    });
  });

  it("offers « Nouveau dossier » at the root without a collection, and every command but the deletion on a missing folder", async () => {
    jest.mocked(listCollections).mockResolvedValue([collection("contrats", "/RH/Contrats")]);
    render(<Explorer webUrl={WEB_URL} />);

    expect(await screen.findByRole("button", { name: "Nouveau dossier" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Déposer des fichiers")).toBeNull();
    expect(screen.queryByRole("button", { name: /: actions$/ })).toBeNull();
    const studio = screen.getByRole("link", { name: "Gérer les droits dans Studio" });
    expect(studio).toHaveAttribute("href", `${WEB_URL}/studio/filemanager/collections`);
    expect(studio).toHaveAttribute("target", "_blank");
    expect(studio).toHaveAttribute("rel", "noopener noreferrer");

    fireEvent.click(screen.getByRole("button", { name: "Dossier RH" }));
    expect(commands()).toEqual(["Déposer des fichiers", "Nouveau sous-dossier", "Dossier", "Studio"]);
    const menu = screen.getByRole("button", { name: "Dossier « RH » : actions" });
    fireEvent.click(menu);
    expect(labels(menu.parentElement as HTMLElement)).toEqual(["Dossier ▾", "Renommer", "Déplacer", "Gérer les droits"]);
  });

  describe("folder missing on the platform (deleted or renamed in Studio)", () => {
    const CONTRATS = collection("contrats", "/RH/Contrats");
    const a = new File(["a"], "a.pdf");

    /** « RH » ouvert : sa collection a disparu, son sous-dossier est resté. */
    async function openMissing(): Promise<void> {
      jest.mocked(listCollections).mockResolvedValue([CONTRATS, collection("finance", "/Finance", 1)]);
      render(<Explorer webUrl={WEB_URL} />);
      await screen.findByRole("button", { name: "Nouveau dossier" });
      openRow("RH");
      // Affiché, pas recréé : seule une action le recrée.
      expect(ensureFolder).not.toHaveBeenCalled();
    }

    it("is created again by an upload, which goes into it and says so", async () => {
      jest.mocked(uploadFiles).mockResolvedValue({ added: ["a"], failed: [] });
      await openMissing();
      fireEvent.change(screen.getByLabelText("Déposer des fichiers"), { target: { files: [a] } });
      await waitFor(() => expect(status()).toHaveTextContent("Le dossier « /RH » n'existait plus : il a été recréé. 1 fichier déposé."));
      expect(ensureFolder).toHaveBeenCalledWith(WEB_URL, expect.objectContaining({ path: ["RH"], collection: null }));
      expect(uploadFiles).toHaveBeenCalledWith(WEB_URL, expect.objectContaining({ id: "neuf", name: "/RH" }), [a], expect.any(Function));

      // L'annonce ne revient pas à l'opération suivante.
      jest.mocked(ensureFolder).mockResolvedValue({ folder: collection("neuf", "/RH"), restored: false });
      fireEvent.drop(document.querySelector(".dex-main") as Element, { dataTransfer: { files: [a], types: ["Files"] } });
      await waitFor(() => expect(uploadFiles).toHaveBeenCalledTimes(2));
      await waitFor(() => expect(status()).toHaveTextContent("1 fichier déposé."));
      expect(status()).not.toHaveTextContent("recréé");
    });

    it("is created again before a subfolder, a rename or a change of rights", async () => {
      jest.mocked(createFolder).mockResolvedValue(collection("paie", "/RH/Paie"));
      jest.mocked(renameFolder).mockResolvedValue({ done: 2, failed: null, skipped: 0 });
      jest.mocked(readRights).mockResolvedValue({ userId: "moi", view: { mode: "all", people: [] }, manage: { mode: "all", people: [] } });
      await openMissing();

      fireEvent.click(screen.getByRole("button", { name: "Nouveau sous-dossier" }));
      let dialog = screen.getByRole("dialog");
      fireEvent.change(within(dialog).getByLabelText("Nom du dossier"), { target: { value: "Paie" } });
      fireEvent.click(within(dialog).getByRole("button", { name: "Créer" }));
      await waitFor(() => expect(status()).toHaveTextContent("il a été recréé. Dossier « /RH/Paie » créé."));
      expect(jest.mocked(ensureFolder).mock.invocationCallOrder[0]).toBeLessThan(jest.mocked(createFolder).mock.invocationCallOrder[0]);

      chooseOnFolder("RH", "Gérer les droits");
      await screen.findByRole("dialog", { name: "Droits de « RH »" });
      expect(readRights).toHaveBeenCalledWith(WEB_URL, "neuf");
      expect(status()).toHaveTextContent("Le dossier « /RH » n'existait plus : il a été recréé.");
      fireEvent.click(screen.getByRole("button", { name: "Annuler" }));

      chooseOnFolder("RH", "Renommer");
      dialog = screen.getByRole("dialog");
      fireEvent.change(within(dialog).getByLabelText("Nom du dossier"), { target: { value: "Ressources" } });
      fireEvent.click(within(dialog).getByRole("button", { name: "Renommer" }));
      await waitFor(() => expect(status()).toHaveTextContent("il a été recréé. 2 dossiers renommés."));
      expect(renameFolder).toHaveBeenCalledWith(WEB_URL, expect.anything(), ["RH"], ["Ressources"]);
    });

    it("can receive a file moved from another folder", async () => {
      jest.mocked(getCollectionFiles).mockResolvedValue({ files: [file("Note.pdf")], unrecognized: 0, sampleKeys: [] });
      await openMissing();
      fireEvent.click(within(treeitem("Finance")).getByText("Finance"));
      await screen.findByRole("link", { name: /^Note\.pdf/ });
      choose("Note.pdf", "Déplacer");
      const dialog = screen.getByRole("dialog");
      expect(labels(dialog)).toEqual(["/RH", "/RH/Contrats", "Annuler"]);
      fireEvent.click(within(dialog).getByRole("button", { name: "/RH" }));
      await waitFor(() => expect(status()).toHaveTextContent("il a été recréé. Fichier déplacé vers « /RH »."));
      expect(moveFile).toHaveBeenCalledWith(WEB_URL, "Notepdf", "finance", "neuf");
    });

    it("is left alone, with the reason, when it exists but the person cannot see it; a subfolder can still be created", async () => {
      jest.mocked(ensureFolder).mockRejectedValue(new OperationError("hidden"));
      jest.mocked(createFolder).mockResolvedValue(collection("paie", "/RH/Paie"));
      await openMissing();
      fireEvent.change(screen.getByLabelText("Déposer des fichiers"), { target: { files: [a] } });
      await waitFor(() => expect(status()).toHaveTextContent("Ce dossier existe, mais vous n'avez pas le droit de le voir. Ses droits se changent dans Studio."));
      expect(uploadFiles).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole("button", { name: "Nouveau sous-dossier" }));
      const dialog = screen.getByRole("dialog");
      fireEvent.change(within(dialog).getByLabelText("Nom du dossier"), { target: { value: "Paie" } });
      fireEvent.click(within(dialog).getByRole("button", { name: "Créer" }));
      await waitFor(() => expect(status()).toHaveTextContent("Dossier « /RH/Paie » créé."));
    });

    it("does not rename a folder someone has moved since it was displayed: the new path starts from the old place", async () => {
      await openRh();
      const moved = collection("rh", "/Finance/RH", 2);
      jest.mocked(listCollections).mockResolvedValue([collection("finance", "/Finance"), moved]);
      jest.mocked(ensureFolder).mockResolvedValue({ folder: moved, restored: false });
      chooseOnFolder("RH", "Renommer");
      const dialog = screen.getByRole("dialog");
      fireEvent.change(within(dialog).getByLabelText("Nom du dossier"), { target: { value: "Ressources" } });
      fireEvent.click(within(dialog).getByRole("button", { name: "Renommer" }));
      await waitFor(() => expect(status()).toHaveTextContent("Dossier introuvable."));
      expect(renameFolder).not.toHaveBeenCalled();
    });

    it("follows a folder renamed since it was displayed, and keeps it open", async () => {
      jest.mocked(uploadFiles).mockResolvedValue({ added: ["a"], failed: [] });
      await openRh();
      const renamed = collection("rh", "/Ressources", 2);
      jest.mocked(listCollections).mockResolvedValue([renamed]);
      jest.mocked(ensureFolder).mockResolvedValue({ folder: renamed, restored: false });
      fireEvent.change(screen.getByLabelText("Déposer des fichiers"), { target: { files: [a] } });
      await waitFor(() => expect(status()).toHaveTextContent("1 fichier déposé."));
      expect(uploadFiles).toHaveBeenCalledWith(WEB_URL, renamed, [a], expect.any(Function));
      expect(screen.getByRole("heading", { name: "Ressources" })).toBeInTheDocument();
      expect(status()).not.toHaveTextContent("recréé");
    });
  });

  it("creates a folder in the current folder, then reloads the folders", async () => {
    jest.mocked(listCollections).mockResolvedValue([RH]);
    jest.mocked(createFolder).mockResolvedValue(collection("contrats", "/RH/Contrats"));
    await openRh();

    fireEvent.click(screen.getByRole("button", { name: "Nouveau sous-dossier" }));
    const dialog = screen.getByRole("dialog", { name: "Nouveau sous-dossier" });
    fireEvent.change(within(dialog).getByLabelText("Nom du dossier"), { target: { value: "Contrats" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Créer" }));

    // Chargement, relecture avant la création, rechargement.
    await waitFor(() => expect(listCollections).toHaveBeenCalledTimes(3));
    expect(createFolder).toHaveBeenCalledWith(WEB_URL, expect.objectContaining({ root: expect.anything() }), expect.objectContaining({ path: ["RH"] }), "Contrats");
    expect(status()).toHaveTextContent("Dossier « /RH/Contrats » créé.");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("closes an open menu on a click elsewhere, when the focus leaves it, or on Escape", async () => {
    await openRh();
    const toggle = screen.getByRole("button", { name: "Actions sur Note.pdf" });
    const open = (): void => {
      fireEvent.click(toggle);
      expect(screen.getByRole("button", { name: "Supprimer de la plateforme" })).toBeInTheDocument();
    };
    const closed = (): void => expect(screen.queryByRole("button", { name: "Supprimer de la plateforme" })).toBeNull();

    open();
    fireEvent.pointerDown(screen.getByRole("heading", { name: "RH" }));
    closed();

    open();
    fireEvent.focusOut(toggle, { relatedTarget: screen.getByRole("searchbox") });
    closed();

    open();
    fireEvent.keyDown(toggle, { key: "Escape" });
    closed();
    expect(toggle).toHaveFocus();
  });

  it("closes an open menu on a click outside the block's shadow root, not on one of its items", async () => {
    const host = document.body.appendChild(document.createElement("div"));
    const container = host.attachShadow({ mode: "open" }).appendChild(document.createElement("div"));
    const block = within(container);
    const { unmount } = render(<Explorer webUrl={WEB_URL} />, { container });
    fireEvent.click(await block.findByRole("button", { name: /^Dossier RH/ }));
    fireEvent.click(await block.findByRole("button", { name: "Actions sur Note.pdf" }));

    fireEvent.pointerDown(block.getByRole("button", { name: "Historique" }));
    expect(block.getByRole("button", { name: "Historique" })).toBeInTheDocument();

    fireEvent.pointerDown(document.body);
    expect(block.queryByRole("button", { name: "Historique" })).toBeNull();
    unmount();
    host.remove();
  });

  it("keeps a menu open when the focus leaves it for nothing (Safari, click on an item)", async () => {
    await openRh();
    const toggle = screen.getByRole("button", { name: "Actions sur Note.pdf" });
    fireEvent.click(toggle);
    fireEvent.focusOut(toggle, { relatedTarget: null });
    expect(screen.getByRole("button", { name: "Historique" })).toBeInTheDocument();
  });

  it("keeps a single menu open", async () => {
    jest.mocked(getCollectionFiles).mockResolvedValue({ files: [file("Note.pdf"), file("Autre.pdf")], unrecognized: 0, sampleKeys: [] });
    await openRh();
    for (const name of ["Note.pdf", "Autre.pdf"]) {
      const toggle = screen.getByRole("button", { name: `Actions sur ${name}` });
      fireEvent.pointerDown(toggle);
      fireEvent.click(toggle);
    }
    expect(document.querySelectorAll('button[aria-expanded="true"]')).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Actions sur Autre.pdf" })).toHaveAttribute("aria-expanded", "true");
  });

  /** Ouvre le menu de Note.pdf avec des rectangles simulés ; `scroller` : ancêtre qui défile (overflow auto), sinon la fenêtre. */
  async function openWith(view: { top: number; bottom: number }, button: { top: number; bottom: number }, scroller?: { top: number; bottom: number }): Promise<Element | null> {
    await openRh();
    const toggle = screen.getByRole("button", { name: "Actions sur Note.pdf" });
    const rect = (top: number, bottom: number): DOMRect => ({ top, bottom, height: bottom - top, left: 0, right: 0, width: 0, x: 0, y: top, toJSON: () => ({}) });
    const holder = toggle.parentElement?.parentElement as HTMLElement;
    if (scroller) {
      holder.style.overflowY = "auto";
    }
    const spy = jest.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      if (this.tagName === "UL") return rect(0, 120);
      if (this === toggle) return rect(button.top, button.bottom);
      return scroller && this === holder ? rect(scroller.top, scroller.bottom) : rect(-10000, 10000);
    });
    const height = window.innerHeight;
    Object.defineProperty(window, "innerHeight", { value: view.bottom, configurable: true });
    try {
      fireEvent.click(toggle);
      return document.querySelector(".dex-menu");
    } finally {
      spy.mockRestore();
      Object.defineProperty(window, "innerHeight", { value: height, configurable: true });
    }
  }

  it("opens upward when there is no room below the window", async () => {
    expect(await openWith({ top: 0, bottom: 500 }, { top: 450, bottom: 480 })).toHaveClass("dex-menu-up");
  });

  it("measures the room below against the nearest scrolling ancestor, not the window", async () => {
    // Fenêtre haute (1000) : place dessous ; le conteneur qui défile s'arrête à 300 : pas assez.
    expect(await openWith({ top: 0, bottom: 1000 }, { top: 250, bottom: 280 }, { top: 0, bottom: 300 })).toHaveClass("dex-menu-up");
  });

  it("stays below when there is even less room above", async () => {
    expect(await openWith({ top: 0, bottom: 100 }, { top: 10, bottom: 40 })).not.toHaveClass("dex-menu-up");
  });

  // Menu de 120 px plus 4 px de marge ; le conteneur dépasse de la fenêtre.
  it.each([
    { side: "upward when only the part above the window is not cut", view: 100, button: [10, 40], holder: [-500, 60], up: true },
    { side: "downward when only the part below the window is not cut", view: 100, button: [60, 90], holder: [0, 500], up: false },
    { side: "on the more visible side when neither is cut", view: 200, button: [110, 140], holder: [-500, 1000], up: true },
    { side: "on the side less cut when both are", view: 100, button: [20, 50], holder: [-50, 90], up: true },
  ])("fitting on neither side of the window, opens $side", async ({ view, button, holder, up }) => {
    const menu = await openWith({ top: 0, bottom: view }, { top: button[0], bottom: button[1] }, { top: holder[0], bottom: holder[1] });
    expect(menu?.className).toBe(up ? "dex-menu dex-menu-up" : "dex-menu");
  });

  it("opens upward when an element around the block, outside its shadow root, cuts what is below", async () => {
    // Comme sur une page Staffbase : le bloc est enveloppé d'un overflow:hidden exactement à sa hauteur.
    const wrapper = document.body.appendChild(document.createElement("div"));
    wrapper.style.overflowY = "hidden";
    const host = wrapper.appendChild(document.createElement("div"));
    const container = host.attachShadow({ mode: "open" }).appendChild(document.createElement("div"));
    const block = within(container);
    const { unmount } = render(<Explorer webUrl={WEB_URL} />, { container });
    fireEvent.click(await block.findByRole("button", { name: /^Dossier RH/ }));
    const toggle = await block.findByRole("button", { name: "Actions sur Note.pdf" });
    const rect = (top: number, bottom: number): DOMRect => ({ top, bottom, height: bottom - top, left: 0, right: 0, width: 0, x: 0, y: top, toJSON: () => ({}) });
    const spy = jest.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      return this.tagName === "UL" ? rect(0, 120) : this === toggle ? rect(250, 280) : this === wrapper ? rect(0, 300) : rect(0, 10000);
    });
    try {
      fireEvent.click(toggle);
      expect(container.querySelector(".dex-menu")).toHaveClass("dex-menu-up");
    } finally {
      spy.mockRestore();
      unmount();
      wrapper.remove();
    }
  });

  it.each([
    { place: "aligned right when it fits", pane: 350, button: 260, menu: "dex-menu", shift: "" },
    { place: "aligned left at the start of a row", pane: 350, button: 0, menu: "dex-menu dex-menu-left", shift: "0px" },
    { place: "shifted to fit between both edges", pane: 273, button: 133, menu: "dex-menu dex-menu-left", shift: "-94px" },
    { place: "at the left edge when the pane is narrower than the menu", pane: 200, button: 100, menu: "dex-menu dex-menu-left", shift: "-100px" },
  ])("opens the menu $place, the same at every opening", async ({ pane, button, menu, shift }) => {
    await openRh();
    const toggle = screen.getByRole("button", { name: "Dossier « RH » : actions" });
    const block = toggle.closest(".dex") as HTMLElement;
    Object.defineProperty(block, "clientWidth", { value: pane });
    // Bloc à 20 px du bord de la fenêtre, menu de 234 px, bouton de 90 px.
    const rect = (left: number, width: number): DOMRect => ({ left, right: left + width, width, top: 0, bottom: 0, height: 0, x: left, y: 0, toJSON: () => ({}) });
    const spy = jest.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      return this === block ? rect(20, pane) : this === toggle ? rect(20 + button, 90) : rect(0, 234);
    });
    try {
      for (let i = 0; i < 2; i++) {
        fireEvent.click(toggle);
        const list = block.querySelector(".dex-menu") as HTMLElement;
        expect(list.className).toBe(menu);
        expect(list.style.marginLeft).toBe(shift);
        fireEvent.click(toggle);
      }
    } finally {
      spy.mockRestore();
    }
  });

  it("shows « ⋯ » on a file's menu, named for the file", async () => {
    await openRh();
    const toggle = screen.getByRole("button", { name: "Actions sur Note.pdf" });
    expect(toggle).toHaveTextContent("⋯");
    expect(toggle.firstElementChild).toHaveAttribute("aria-hidden", "true");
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
    openRow("Contrats");

    chooseOnFolder("Contrats", "Renommer");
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
    openRow("Contrats");
    // Droits changés dans Studio depuis l'affichage de l'arbre.
    jest.mocked(listCollections).mockResolvedValueOnce([RH, { ...collection("contrats", "/RH/Contrats"), accessorIds: ["g2"], adminIds: ["a2"] }]);

    chooseOnFolder("Contrats", "Renommer");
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
    openRow("Contrats");

    chooseOnFolder("Contrats", "Déplacer");
    const dialog = screen.getByRole("dialog", { name: "Déplacer « Contrats » vers…" });
    expect(labels(dialog)).toEqual(["Tous les dossiers", "/Finance", "Annuler"]);
    fireEvent.click(within(dialog).getByRole("button", { name: "/Finance" }));

    await waitFor(() => expect(status()).toHaveTextContent("2 dossiers renommés."));
    expect(renameFolder).toHaveBeenCalledWith(WEB_URL, expect.anything(), ["RH", "Contrats"], ["Finance", "Contrats"]);
  });

  it("shows the toolbar matching the open folder", async () => {
    // Racine de l'explorateur sans collection.
    const first = render(<Explorer webUrl={WEB_URL} />);
    await screen.findByRole("button", { name: "Nouveau dossier" });
    expect(commands()).toEqual(["Nouveau dossier", "Studio"]);

    // Dossier avec collection ; ses lignes de sous-dossier n'ont plus de menu.
    openRow("RH");
    expect(commands()).toEqual(["Déposer des fichiers", "Nouveau sous-dossier", "Dossier", "Studio"]);
    expect(within(screen.getByRole("button", { name: /^Dossier Contrats/ }).closest("li") as HTMLElement).getAllByRole("button")).toHaveLength(1);
    const menu = screen.getByRole("button", { name: "Dossier « RH » : actions" });
    fireEvent.click(menu);
    expect(labels(menu.parentElement as HTMLElement)).toEqual(["Dossier ▾", "Renommer", "Déplacer", "Gérer les droits", "Supprimer"]);
    expect(within(menu).getByText("▾")).toHaveAttribute("aria-hidden", "true");
    expectNeutralButtons(screen.getByTestId("document-explorer"));
    first.unmount();

    // Racine réglée sur un dossier qui manque : il se recrée comme les autres.
    jest.mocked(listCollections).mockResolvedValue([collection("a26", "/Achats/2026")]);
    const second = render(<Explorer webUrl={WEB_URL} rootPath="/Achats" />);
    await screen.findByRole("button", { name: "Nouveau sous-dossier" });
    expect(commands()).toEqual(["Déposer des fichiers", "Nouveau sous-dossier", "Dossier", "Studio"]);
    second.unmount();

    // Racine de l'explorateur avec collection : la renommer ou la supprimer casserait le réglage de la page.
    jest.mocked(listCollections).mockResolvedValue(COLLECTIONS);
    render(<Explorer webUrl={WEB_URL} rootPath="/RH" />);
    await screen.findByRole("button", { name: "Nouveau sous-dossier" });
    expect(commands()).toEqual(["Déposer des fichiers", "Nouveau sous-dossier", "Dossier", "Studio"]);
    const rootMenu = screen.getByRole("button", { name: "Dossier « RH » : actions" });
    fireEvent.click(rootMenu);
    expect(labels(rootMenu.parentElement as HTMLElement)).toEqual(["Dossier ▾", "Gérer les droits"]);
  });

  describe("folder rights", () => {
    const person = (id: string, title: string, group = false): Accessor => ({ id, title, group });
    const ME = person("moi", "Ana");
    const PY = person("py", "Pierre-Yves");
    const MANAGERS = person("g1", "Managers", true);
    const dialog = (): HTMLElement => screen.getByRole("dialog", { name: "Droits de « RH »" });
    const group = (name: string) => within(within(dialog()).getByRole("group", { name }));

    async function openRights(view = [PY], manage = [ME]): Promise<void> {
      jest.mocked(readRights).mockResolvedValue({ userId: "moi", view: { mode: "selected", people: view }, manage: { mode: "selected", people: manage } });
      await openRh();
      chooseOnFolder("RH", "Gérer les droits");
      await screen.findByRole("dialog", { name: "Droits de « RH »" });
    }

    it("shows the rights read again on the platform, and saves the new ones", async () => {
      jest.mocked(saveRights).mockResolvedValue({ updated: 1, failed: [] });
      await openRights();
      expect(readRights).toHaveBeenCalledWith(WEB_URL, "rh");
      expect(group("Vue").getByRole("radio", { name: "Utilisateurs ou groupes sélectionnés" })).toBeChecked();
      expect(group("Gérer").getAllByRole("radio")).toHaveLength(2);
      expect(group("Gérer").getByRole("radio", { name: "Utilisateurs ou groupes sélectionnés" })).toBeChecked();
      expectNeutralButtons(dialog());

      fireEvent.click(group("Vue").getByRole("radio", { name: "Tous les utilisateurs" }));
      expect(group("Vue").queryByText("Pierre-Yves")).toBeNull();
      expect(group("Vue").queryByRole("searchbox")).toBeNull();
      fireEvent.click(within(dialog()).getByRole("button", { name: "Enregistrer" }));
      await waitFor(() => expect(status()).toHaveTextContent("Droits enregistrés."));
      expect(saveRights).toHaveBeenCalledWith(WEB_URL, "rh", { view: { mode: "all", people: [PY] }, manage: { mode: "selected", people: [ME] } }, true);
    });

    it("applies the rights to all the subfolders unless unchecked, and names the folders it could not change", async () => {
      jest.mocked(saveRights).mockResolvedValue({ updated: 2, failed: [{ name: "/RH/Contrats/2026", error: new ApiError(403, "no") }] });
      await openRights();
      const below = within(dialog()).getByRole("checkbox", { name: "Appliquer aussi à tous ses sous-dossiers, en remplaçant leurs droits" });
      expect(below).toBeChecked();
      fireEvent.click(within(dialog()).getByRole("button", { name: "Enregistrer" }));
      await waitFor(() =>
        expect(status()).toHaveTextContent("Droits enregistrés sur 2 dossiers. Droits non modifiés : /RH/Contrats/2026. Vous n'avez pas le droit de modifier ce dossier."),
      );
      expect(saveRights).toHaveBeenLastCalledWith(WEB_URL, "rh", expect.anything(), true);

      chooseOnFolder("RH", "Gérer les droits");
      fireEvent.click(await within(await screen.findByRole("dialog", { name: "Droits de « RH »" })).findByRole("checkbox"));
      fireEvent.click(within(dialog()).getByRole("button", { name: "Enregistrer" }));
      await waitFor(() => expect(saveRights).toHaveBeenCalledTimes(2));
      expect(saveRights).toHaveBeenLastCalledWith(WEB_URL, "rh", expect.anything(), false);
    });

    it("offers no such choice on a folder without subfolders", async () => {
      jest.mocked(saveRights).mockResolvedValue({ updated: 1, failed: [] });
      jest.mocked(readRights).mockResolvedValue({ userId: "moi", view: { mode: "all", people: [] }, manage: { mode: "selected", people: [ME] } });
      await openRh();
      fireEvent.click(within(treeitem("Finance")).getByText("Finance"));
      await screen.findByRole("button", { name: "Dossier « Finance » : actions" });
      chooseOnFolder("Finance", "Gérer les droits");
      const finance = await screen.findByRole("dialog", { name: "Droits de « Finance »" });
      expect(within(finance).queryByRole("checkbox")).toBeNull();
      fireEvent.click(within(finance).getByRole("button", { name: "Enregistrer" }));
      await waitFor(() => expect(saveRights).toHaveBeenCalledWith(WEB_URL, "finance", expect.anything(), false));
    });

    it("marks the connected person, who cannot drop their own rights by mistake", async () => {
      await openRights([ME, PY]);
      expect(group("Vue").getByText("Ana (vous)")).toBeInTheDocument();
      expect(group("Gérer").getByText("Ana (vous)")).toBeInTheDocument();
      expect(within(dialog()).queryByRole("button", { name: /^Retirer Ana/ })).toBeNull();
      expect(group("Vue").getByRole("button", { name: "Retirer Pierre-Yves" })).toBeInTheDocument();
    });

    it("lets a person who was not in the list add themselves, then change their mind", async () => {
      jest.mocked(searchAccessors).mockResolvedValue([ME]);
      await openRights([PY], [PY]);
      expect(within(dialog()).queryByText("Ana (vous)")).toBeNull();
      fireEvent.change(group("Gérer").getByRole("searchbox"), { target: { value: "ana" } });
      fireEvent.click(await group("Gérer").findByRole("button", { name: "Ana (vous)" }));
      fireEvent.click(group("Gérer").getByRole("button", { name: "Retirer Ana (vous)" }));
      expect(group("Gérer").queryByText("Ana (vous)")).toBeNull();
    });

    it("finds people and groups by name, adds and removes them", async () => {
      jest.mocked(searchAccessors).mockResolvedValue([PY, MANAGERS]);
      jest.mocked(saveRights).mockResolvedValue({ updated: 1, failed: [] });
      await openRights();
      const search = group("Vue").getByRole("searchbox", { name: "Ajouter un utilisateur ou un groupe" });
      fireEvent.change(search, { target: { value: " man " } });
      // Déjà choisi : Pierre-Yves n'est pas reproposé.
      fireEvent.click(await group("Vue").findByRole("button", { name: "Managers groupe" }));
      expect(searchAccessors).toHaveBeenCalledWith(WEB_URL, "man", expect.any(AbortSignal));
      expect(search).toHaveValue("");
      expect(search).toHaveFocus();
      fireEvent.click(group("Vue").getByRole("button", { name: "Retirer Pierre-Yves" }));
      expect(search).toHaveFocus();
      // Entrée dans la recherche n'enregistre pas la fenêtre.
      expect(fireEvent.keyDown(search, { key: "Enter" })).toBe(false);

      fireEvent.click(within(dialog()).getByRole("button", { name: "Enregistrer" }));
      await waitFor(() => expect(saveRights).toHaveBeenCalledWith(WEB_URL, "rh", expect.objectContaining({ view: { mode: "selected", people: [MANAGERS] } }), true));
    });

    it("says when nobody is found, when the search fails, and names an unknown reader", async () => {
      await openRights([person("parti", "")]);
      expect(group("Vue").getByText("Utilisateur ou groupe inconnu")).toBeInTheDocument();
      const search = group("Vue").getByRole("searchbox");
      jest.mocked(searchAccessors).mockResolvedValueOnce([]);
      fireEvent.change(search, { target: { value: "zzz" } });
      await waitFor(() => expect(group("Vue").getByRole("status")).toHaveTextContent("Aucun résultat."));
      jest.mocked(searchAccessors).mockRejectedValueOnce(new ApiError(500, "no"));
      fireEvent.change(search, { target: { value: "zz" } });
      await waitFor(() => expect(group("Vue").getByRole("status")).toHaveTextContent("L'opération a échoué."));
    });

    it("refuses an empty selection, as Studio does", async () => {
      await openRights();
      fireEvent.click(group("Vue").getByRole("button", { name: "Retirer Pierre-Yves" }));
      fireEvent.click(within(dialog()).getByRole("button", { name: "Enregistrer" }));
      expect(within(dialog()).getByRole("alert")).toHaveTextContent("Sélectionnez au moins un utilisateur ou un groupe.");
      expect(saveRights).not.toHaveBeenCalled();
    });

    it("explains a refusal (403) when reading or saving", async () => {
      jest.mocked(saveRights).mockRejectedValue(new ApiError(403, "no"));
      await openRights();
      fireEvent.click(within(dialog()).getByRole("button", { name: "Enregistrer" }));
      await waitFor(() => expect(status()).toHaveTextContent("Vous n'avez pas le droit de modifier ce dossier."));
      jest.mocked(readRights).mockRejectedValue(new ApiError(403, "no"));
      chooseOnFolder("RH", "Gérer les droits");
      await waitFor(() => expect(status()).toHaveTextContent("Vous n'avez pas le droit de modifier ce dossier."));
      expect(screen.queryByRole("dialog")).toBeNull();
    });
  });

  describe("right click on a folder", () => {
    const row = (name: string): HTMLElement => screen.getByRole("button", { name: new RegExp(`^Dossier ${name}`) });
    const label = (name: string): HTMLElement => within(treeitem(name)).getByText(name);
    const menu = (name: string): HTMLElement => screen.getByRole("dialog", { name: `Dossier « ${name} » : actions` });

    it("offers the folder's commands on a tree item and on a row, without opening the folder", async () => {
      await openRh();
      const files = jest.mocked(getCollectionFiles).mock.calls.length;
      for (const [target, name] of [[label("Finance"), "Finance"], [row("Contrats"), "Contrats"]] as const) {
        // `false` : le menu du navigateur ne s'ouvre pas par-dessus.
        expect(fireEvent.contextMenu(target, { clientX: 20, clientY: 30 })).toBe(false);
        expect(labels(menu(name))).toEqual(["Nouveau sous-dossier", "Renommer", "Déplacer", "Gérer les droits", "Supprimer"]);
        expect(menu(name)).toHaveStyle({ left: "20px", top: "30px" });
        expectNeutralButtons(menu(name));
        fireEvent(menu(name), new Event("close"));
        expect(screen.queryByRole("dialog")).toBeNull();
      }
      expect(getCollectionFiles).toHaveBeenCalledTimes(files);
    });

    it("acts on the folder under the pointer, not on the open one", async () => {
      jest.mocked(renameFolder).mockResolvedValue({ done: 1, failed: null, skipped: 0 });
      await openRh();
      fireEvent.contextMenu(label("Finance"));
      fireEvent.click(within(menu("Finance")).getByRole("button", { name: "Renommer" }));
      const dialog = screen.getByRole("dialog", { name: "Renommer « Finance »" });
      fireEvent.change(within(dialog).getByLabelText("Nom du dossier"), { target: { value: "Compta" } });
      fireEvent.click(within(dialog).getByRole("button", { name: "Renommer" }));
      await waitFor(() => expect(status()).toHaveTextContent("1 dossier renommé."));
      expect(renameFolder).toHaveBeenCalledWith(WEB_URL, expect.anything(), ["Finance"], ["Compta"]);
      expect(screen.getByRole("heading", { name: "RH" })).toBeInTheDocument();
    });

    it("opens from the keyboard on the focused tree item, and closes on a press outside", async () => {
      await openRh();
      fireEvent.contextMenu(treeitem("RH"));
      fireEvent.pointerDown(within(menu("RH")).getByRole("button", { name: "Renommer" }));
      expect(menu("RH")).toBeInTheDocument();
      fireEvent.pointerDown(menu("RH"));
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("stays inside the window", async () => {
      await openRh();
      const spy = jest.spyOn(HTMLDialogElement.prototype, "getBoundingClientRect").mockReturnValue({ width: 200, height: 150 } as DOMRect);
      fireEvent.contextMenu(label("RH"), { clientX: window.innerWidth - 10, clientY: window.innerHeight - 10 });
      spy.mockRestore();
      expect(menu("RH")).toHaveStyle({ left: `${window.innerWidth - 200}px`, top: `${window.innerHeight - 150}px` });
    });

    it("only creates at the explorer's root, does not delete a missing folder, and leaves readers the browser's menu", async () => {
      jest.mocked(listCollections).mockResolvedValue([collection("a26", "/Achats/2026")]);
      const { unmount } = render(<Explorer webUrl={WEB_URL} />);
      await screen.findByRole("button", { name: "Nouveau dossier" });
      fireEvent.contextMenu(label("Tous les dossiers"));
      expect(labels(menu("Tous les dossiers"))).toEqual(["Nouveau dossier"]);
      fireEvent(menu("Tous les dossiers"), new Event("close"));
      fireEvent.contextMenu(label("Achats"));
      expect(labels(menu("Achats"))).toEqual(["Nouveau sous-dossier", "Renommer", "Déplacer", "Gérer les droits"]);
      unmount();

      jest.mocked(canManageFiles).mockResolvedValue(false);
      render(<Explorer webUrl={WEB_URL} />);
      await screen.findByRole("treeitem", { name: "Achats" });
      await act(async () => {});
      expect(fireEvent.contextMenu(label("Achats"))).toBe(true);
      expect(fireEvent.contextMenu(label("Tous les dossiers"))).toBe(true);
    });
  });

  it("renames the open folder and keeps it open at its new path", async () => {
    jest.mocked(renameFolder).mockResolvedValue({ done: 1, skipped: 0, failed: null });
    await openRh();
    jest.mocked(listCollections).mockResolvedValue([collection("rh", "/Ressources humaines", 1), collection("finance", "/Finance")]);

    chooseOnFolder("RH", "Renommer");
    const dialog = screen.getByRole("dialog", { name: "Renommer « RH »" });
    fireEvent.change(within(dialog).getByLabelText("Nom du dossier"), { target: { value: "Ressources humaines" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Renommer" }));

    expect(await screen.findByRole("heading", { level: 4, name: "Ressources humaines" })).toBeInTheDocument();
    expect(treeitem("Ressources humaines")).toHaveAttribute("aria-selected", "true");
    expect(renameFolder).toHaveBeenCalledWith(WEB_URL, expect.anything(), ["RH"], ["Ressources humaines"]);
  });

  it("moves the open folder and keeps it open under its new parent", async () => {
    jest.mocked(renameFolder).mockResolvedValue({ done: 2, skipped: 0, failed: null });
    await openRh();
    openRow("Contrats");
    jest.mocked(listCollections).mockResolvedValue([RH, collection("finance", "/Finance"), collection("contrats", "/Finance/Contrats"), collection("c2026", "/Finance/Contrats/2026")]);

    chooseOnFolder("Contrats", "Déplacer");
    fireEvent.click(within(screen.getByRole("dialog", { name: "Déplacer « Contrats » vers…" })).getByRole("button", { name: "/Finance" }));

    const breadcrumb = screen.getByRole("navigation", { name: "Fil d'Ariane" });
    expect(await within(breadcrumb).findByRole("button", { name: "Finance" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 4, name: "Contrats" })).toBeInTheDocument();
    // Ses nouveaux parents sont dépliés : il reste visible et choisi dans l'arbre.
    expect(treeitem("Contrats")).toHaveAttribute("aria-selected", "true");
  });

  it("deletes the open folder and opens its parent", async () => {
    await openRh();
    openRow("Contrats");

    chooseOnFolder("Contrats", "Supprimer");
    fireEvent.click(within(screen.getByRole("dialog", { name: "Supprimer le dossier « Contrats » ?" })).getByRole("button", { name: "Supprimer" }));

    // Rechargement inchangé (Contrats encore listé) : seule l'opération ramène au parent.
    await waitFor(() => expect(status()).toHaveTextContent("Dossier supprimé."));
    // Le menu de Contrats n'existe plus : le focus va au titre, pas au menu de RH.
    expect(screen.getByRole("heading", { level: 4, name: "RH" })).toHaveFocus();
  });

  it("clears the search with the deleted folder, not the one typed in another folder meanwhile", async () => {
    let finish: () => void = () => {};
    jest.mocked(deleteFolder).mockImplementation(() => new Promise((resolve) => (finish = resolve)));
    await openRh();
    const removeContrats = (): void => {
      openRow("Contrats");
      fireEvent.change(screen.getByRole("searchbox"), { target: { value: "note" } });
      chooseOnFolder("Contrats", "Supprimer");
      fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Supprimer" }));
    };

    removeContrats();
    await act(async () => finish());
    await waitFor(() => expect(status()).toHaveTextContent("Dossier supprimé."));
    expect(screen.getByRole("heading", { level: 4, name: "RH" })).toBeInTheDocument();
    expect(screen.getByRole("searchbox")).toHaveValue("");

    removeContrats();
    fireEvent.click(within(treeitem("Finance")).getByText("Finance"));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "budget" } });
    await act(async () => finish());
    await waitFor(() => expect(status()).toHaveTextContent("Dossier supprimé."));
    expect(screen.getByRole("heading", { level: 4, name: "Finance" })).toBeInTheDocument();
    expect(screen.getByRole("searchbox")).toHaveValue("budget");
  });

  it("creates a subfolder and unfolds the open folder to show it", async () => {
    jest.mocked(createFolder).mockResolvedValue(collection("paie", "/RH/Paie"));
    await openRh();
    fireEvent.click(treeitem("RH").querySelector(".dex-tree-chevron") as HTMLElement);
    expect(treeitem("RH")).toHaveAttribute("aria-expanded", "false");
    jest.mocked(listCollections).mockResolvedValue([...COLLECTIONS, collection("paie", "/RH/Paie")]);

    fireEvent.click(screen.getByRole("button", { name: "Nouveau sous-dossier" }));
    const dialog = screen.getByRole("dialog", { name: "Nouveau sous-dossier" });
    fireEvent.change(within(dialog).getByLabelText("Nom du dossier"), { target: { value: "Paie" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Créer" }));

    expect(await screen.findByRole("treeitem", { name: "Paie" })).toBeInTheDocument();
    expect(treeitem("RH")).toHaveAttribute("aria-expanded", "true");
  });

  it("falls back to the nearest folder left when the open folder vanished, and forgets the vanished unfolded folders", async () => {
    jest.mocked(uploadFiles).mockResolvedValue({ added: [], failed: [{ name: "a.pdf", error: new ApiError(404, "HTTP 404") }] });
    await openRh();
    openRow("Contrats");
    expect(treeitem("Contrats")).toHaveAttribute("aria-expanded", "true");
    // Contrats et 2026 supprimés ailleurs pendant que Contrats est ouvert.
    jest.mocked(listCollections).mockResolvedValue([RH, collection("finance", "/Finance")]);

    fireEvent.change(screen.getByLabelText("Déposer des fichiers"), { target: { files: [new File(["a"], "a.pdf")] } });
    expect(await screen.findByRole("heading", { level: 4, name: "RH" })).toBeInTheDocument();
    expect(treeitem("RH")).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByRole("treeitem", { name: "Contrats" })).toBeNull();

    // Contrats revient plus tard, un autre dossier étant ouvert : il revient replié.
    fireEvent.click(within(treeitem("Finance")).getByText("Finance"));
    jest.mocked(listCollections).mockResolvedValue(COLLECTIONS);
    fireEvent.change(screen.getByLabelText("Déposer des fichiers"), { target: { files: [new File(["b"], "b.pdf")] } });
    expect(await screen.findByRole("treeitem", { name: "Contrats" })).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("treeitem", { name: "2026" })).toBeNull();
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
    expect(screen.getByRole("button", { name: "Nouveau sous-dossier" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Actions sur Note.pdf" })).toBeDisabled();

    await act(async () => finish({ added: ["m1"], failed: [{ name: "b.pdf", error: new ApiError(500, "HTTP 500") }] }));
    expect(status()).toHaveTextContent("1 fichier déposé. Échec du dépôt : b.pdf.");
    expect(screen.getByRole("button", { name: "Nouveau sous-dossier" })).toBeEnabled();

    jest.mocked(uploadFiles).mockResolvedValue({ added: ["m2"], failed: [] });
    fireEvent.drop(screen.getByRole("link", { name: /^Note\.pdf/ }).closest("ul") as HTMLElement, { dataTransfer: { files: [a] } });
    await waitFor(() => expect(status()).toHaveTextContent("1 fichier déposé."));
    expect(uploadFiles).toHaveBeenLastCalledWith(WEB_URL, RH, [a], expect.any(Function));
  });

  it("takes files dropped anywhere on the open folder's pane, and never lets the browser open a dropped file", async () => {
    let finish: (report: UploadReport) => void = () => {};
    jest.mocked(uploadFiles).mockImplementation(() => new Promise((resolve) => (finish = resolve)));
    await openRh();
    const pane = document.querySelector(".dex-main") as HTMLElement;
    const a = new File(["a"], "a.pdf");
    const files = { files: [a], types: ["Files"], dropEffect: "copy" };
    /** Survol puis dépôt ; vrai si le navigateur est empêché d'ouvrir le fichier. */
    const drop = (): boolean => {
      const over = fireEvent.dragOver(pane, { dataTransfer: files });
      const dropped = fireEvent.drop(pane, { dataTransfer: files });
      return !over && !dropped;
    };

    fireEvent.dragOver(pane, { dataTransfer: files });
    expect(pane).toHaveClass("dex-drop");
    expect(drop()).toBe(true);
    expect(pane).not.toHaveClass("dex-drop");
    await waitFor(() => expect(uploadFiles).toHaveBeenCalledTimes(1));
    expect(uploadFiles).toHaveBeenCalledWith(WEB_URL, RH, [a], expect.any(Function));

    // Zone inactive : opération en cours, recherche, racine sans collection. Le fichier n'est ni déposé ni ouvert.
    expect(drop()).toBe(true);
    await act(async () => finish({ added: ["m1"], failed: [] }));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "note" } });
    await screen.findByRole("link", { name: /^Note\.pdf/ });
    fireEvent.dragOver(pane, { dataTransfer: files });
    expect(pane).not.toHaveClass("dex-drop");
    expect(drop()).toBe(true);
    fireEvent.click(within(treeitem("Tous les dossiers")).getByText("Tous les dossiers"));
    expect(drop()).toBe(true);
    expect(uploadFiles).toHaveBeenCalledTimes(1);

    // Du texte glissé dans la recherche reste l'affaire du navigateur.
    const text = { files: [], types: ["text/plain"] };
    expect(fireEvent.dragOver(screen.getByRole("searchbox"), { dataTransfer: text })).toBe(true);
    expect(fireEvent.drop(screen.getByRole("searchbox"), { dataTransfer: text })).toBe(true);
  });

  it("uploads nothing when a reader drops a file on the pane", async () => {
    jest.mocked(canManageFiles).mockResolvedValue(false);
    render(<Explorer webUrl={WEB_URL} />);
    fireEvent.click(await screen.findByRole("button", { name: /^Dossier RH/ }));
    await screen.findByRole("link", { name: /^Note\.pdf/ });
    const pane = document.querySelector(".dex-main") as HTMLElement;
    const files = { files: [new File(["a"], "a.pdf")], types: ["Files"], dropEffect: "copy" };

    fireEvent.dragOver(pane, { dataTransfer: files });
    expect(pane).not.toHaveClass("dex-drop");
    // Refusé, mais pas ouvert non plus par le navigateur.
    expect(fireEvent.drop(pane, { dataTransfer: files })).toBe(false);
    expect(uploadFiles).not.toHaveBeenCalled();
  });

  it("explains a refused deletion: folder not empty, or no right on the folder (403)", async () => {
    jest
      .mocked(deleteFolder)
      .mockRejectedValueOnce(new OperationError("not-empty"))
      .mockRejectedValueOnce(new ApiError(403, "HTTP 403"));
    await openRh();
    openRow("Contrats");

    chooseOnFolder("Contrats", "Supprimer");
    fireEvent.click(within(screen.getByRole("dialog", { name: "Supprimer le dossier « Contrats » ?" })).getByRole("button", { name: "Supprimer" }));
    await waitFor(() => expect(status()).toHaveTextContent("Le dossier n'est pas vide : supprimez d'abord ses fichiers et sous-dossiers."));
    expect(deleteFolder).toHaveBeenCalledWith(WEB_URL, expect.objectContaining({ path: ["RH", "Contrats"] }));

    chooseOnFolder("Contrats", "Supprimer");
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

  it("keeps the name dialog open with the error under the field", async () => {
    await openRh();
    fireEvent.click(screen.getByRole("button", { name: "Nouveau sous-dossier" }));
    const dialog = screen.getByRole("dialog", { name: "Nouveau sous-dossier" });
    const input = within(dialog).getByRole("textbox", { name: "Nom du dossier" });
    const create = within(dialog).getByRole("button", { name: "Créer" });

    // Champ vide : message sous le champ, pas la bulle du navigateur.
    fireEvent.click(create);
    expect(screen.getByRole("dialog", { name: "Nouveau sous-dossier" })).toBe(dialog);
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAccessibleDescription("Le nom est vide.");
    expect(within(dialog).getByRole("alert")).toHaveTextContent("Le nom est vide.");
    expect(input).toHaveAttribute("aria-required", "true");

    fireEvent.change(input, { target: { value: "a/b" } });
    fireEvent.click(create);
    expect(screen.getByRole("dialog", { name: "Nouveau sous-dossier" })).toBe(dialog);
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAccessibleDescription("Le nom ne peut pas contenir « / ».");
    expect(input).toHaveValue("a/b");
    expect(input).toHaveFocus();

    fireEvent.change(input, { target: { value: "Contrats" } });
    fireEvent.click(create);
    expect(input).toHaveAccessibleDescription("Un dossier porte déjà ce nom.");
    expect(createFolder).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Annuler" }));

    // Son propre nom n'est pas « déjà pris » : la fenêtre se ferme sans appel.
    openRow("Contrats");
    chooseOnFolder("Contrats", "Renommer");
    fireEvent.click(within(screen.getByRole("dialog", { name: "Renommer « Contrats »" })).getByRole("button", { name: "Renommer" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(renameFolder).not.toHaveBeenCalled();
  });

  it("gives a collection to an intermediate folder, but never renames a folder onto it, which would merge the two", async () => {
    jest.mocked(createFolder).mockResolvedValue(collection("projets", "/Projets"));
    jest.mocked(listCollections).mockResolvedValue([RH, collection("alpha", "/Projets/Alpha")]);
    await openRh();
    const submit = (title: string, confirm: string): HTMLElement => {
      const dialog = screen.getByRole("dialog", { name: title });
      fireEvent.change(within(dialog).getByLabelText("Nom du dossier"), { target: { value: "Projets" } });
      fireEvent.click(within(dialog).getByRole("button", { name: confirm }));
      return dialog;
    };

    chooseOnFolder("RH", "Renommer");
    const dialog = submit("Renommer « RH »", "Renommer");
    expect(within(dialog).getByRole("alert")).toHaveTextContent("Un dossier porte déjà ce nom.");
    expect(renameFolder).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Annuler" }));

    fireEvent.click(within(treeitem("Tous les dossiers")).getByText("Tous les dossiers"));
    fireEvent.click(screen.getByRole("button", { name: "Nouveau dossier" }));
    submit("Nouveau dossier", "Créer");
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(status()).toHaveTextContent("Dossier « /Projets » créé."));
    expect(createFolder).toHaveBeenCalledWith(WEB_URL, expect.anything(), expect.objectContaining({ path: [] }), "Projets");
  });

  it("puts the focus on the open folder's title when the focused row is gone after an operation", async () => {
    jest.mocked(getUsage).mockResolvedValue({ pages: [], partial: false });
    await openRh();
    const toggle = screen.getByRole("button", { name: "Actions sur Note.pdf" });
    choose("Note.pdf", "Supprimer de la plateforme");
    const dialog = await screen.findByRole("dialog", { name: "Supprimer « Note.pdf » de la plateforme ?" });
    expect(toggle).toHaveFocus();
    // Rechargement suivant sans Note.pdf.
    jest.mocked(getCollectionFiles).mockResolvedValue({ files: [], unrecognized: 0, sampleKeys: [] });

    fireEvent.click(within(dialog).getByRole("button", { name: "Supprimer" }));
    await waitFor(() => expect(screen.queryByRole("link", { name: /^Note\.pdf/ })).toBeNull());
    await waitFor(() => expect(screen.getByRole("heading", { level: 4, name: "RH" })).toHaveFocus());
  });

  it("gives the focus back to the menu button when its row is still there after an operation", async () => {
    jest.mocked(addEntries).mockRejectedValueOnce(new ApiError(500, "HTTP 500"));
    await openRh();
    for (const message of ["L'opération a échoué.", "Fichier copié vers « /Finance »."]) {
      choose("Note.pdf", "Copier vers");
      const target = within(screen.getByRole("dialog")).getByRole("button", { name: "/Finance" });
      // Comme dans un navigateur : le focus est dans la fenêtre quand elle se ferme.
      act(() => target.focus());
      fireEvent.click(target);
      await waitFor(() => expect(status()).toHaveTextContent(message));
      expect(screen.getByRole("button", { name: "Actions sur Note.pdf" })).toHaveFocus();
    }
  });

  it("leaves the focus alone when it was on the page before a drop, or moved elsewhere during the operation", async () => {
    let finish: (report: UploadReport) => void = () => {};
    jest.mocked(uploadFiles).mockImplementation(() => new Promise((resolve) => (finish = resolve)));
    await openRh();
    const drop = (): boolean =>
      fireEvent.drop(screen.getByRole("link", { name: /^Note\.pdf/ }).closest("ul") as HTMLElement, { dataTransfer: { files: [new File(["a"], "a.pdf")] } });

    act(() => (document.activeElement as HTMLElement).blur());
    expect(document.body).toHaveFocus();
    drop();
    await waitFor(() => expect(uploadFiles).toHaveBeenCalledTimes(1));
    await act(async () => finish({ added: ["m1"], failed: [] }));
    await waitFor(() => expect(status()).toHaveTextContent("1 fichier déposé."));
    expect(document.body).toHaveFocus();

    act(() => screen.getByRole("button", { name: "Nouveau sous-dossier" }).focus());
    drop();
    act(() => screen.getByRole("searchbox").focus());
    await waitFor(() => expect(uploadFiles).toHaveBeenCalledTimes(2));
    await act(async () => finish({ added: ["m1"], failed: [] }));
    await waitFor(() => expect(status()).toHaveTextContent("1 fichier déposé."));
    expect(screen.getByRole("searchbox")).toHaveFocus();
  });

  it("says « Opération en cours… » and marks the list busy during an operation", async () => {
    let finish: () => void = () => {};
    jest.mocked(deleteFolder).mockImplementation(() => new Promise((resolve) => (finish = resolve)));
    await openRh();
    openRow("Contrats");

    chooseOnFolder("Contrats", "Supprimer");
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Supprimer" }));
    expect(status()).toHaveTextContent("Opération en cours…");
    expect(screen.getByRole("button", { name: /^Dossier 2026/ }).closest("ul")).toHaveAttribute("aria-busy", "true");

    await act(async () => finish());
    await waitFor(() => expect(status()).toHaveTextContent("Dossier supprimé."));
    expect(screen.getByRole("button", { name: /^Dossier Contrats/ }).closest("ul")).not.toHaveAttribute("aria-busy", "true");
  });

  it("dims the upload button during an operation, like the other buttons", async () => {
    let finish: () => void = () => {};
    jest.mocked(removeEntries).mockImplementation(() => new Promise((resolve) => (finish = resolve)));
    await openRh();
    const upload = screen.getByText("Déposer des fichiers");
    expect(upload).not.toHaveStyle({ opacity: "0.5" });
    choose("Note.pdf", "Retirer du dossier");
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Retirer" }));
    expect(upload).toHaveStyle({ opacity: "0.5" });
    await act(async () => finish());
    await waitFor(() => expect(upload).not.toHaveStyle({ opacity: "0.5" }));
  });

  describe("bringing the operation messages into view", () => {
    let resize: (width: number) => void = () => {};
    /** À chaque appel : le message alors affiché et l'élément focalisé. */
    const seen: [string, Element | null][] = [];
    const scroll = jest.spyOn(Element.prototype, "scrollIntoView");

    beforeEach(() => {
      seen.length = 0;
      scroll.mockImplementation(function (this: Element, options) {
        expect(this).toBe(status());
        expect(options).toEqual({ block: "nearest" });
        seen.push([this.lastChild?.textContent ?? "", document.activeElement]);
      });
      globalThis.ResizeObserver = class {
        constructor(callback: ResizeObserverCallback) {
          resize = (width) => act(() => callback([{ contentRect: { width } } as ResizeObserverEntry], this as unknown as ResizeObserver));
        }
        observe(): void {}
        disconnect(): void {}
      } as unknown as typeof ResizeObserver;
    });
    afterEach(() => {
      delete (globalThis as { ResizeObserver?: unknown }).ResizeObserver;
    });
    afterAll(() => scroll.mockRestore());

    /** Copie Note.pdf vers Finance, le focus étant dans la fenêtre quand elle se ferme. */
    const copyNote = async (message: string): Promise<void> => {
      choose("Note.pdf", "Copier vers");
      const target = within(screen.getByRole("dialog")).getByRole("button", { name: "/Finance" });
      act(() => target.focus());
      fireEvent.click(target);
      await waitFor(() => expect(status()).toHaveTextContent(message));
    };
    const follows = (a: Element, b: Element): boolean => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

    it("shows them between the toolbar and the search in the narrow form, in view once the focus is back on the row", async () => {
      jest.mocked(addEntries).mockResolvedValueOnce().mockRejectedValueOnce(new ApiError(500, "HTTP 500"));
      await openRh();
      resize(400);
      expect(follows(document.querySelector(".dex-toolbar") as Element, status())).toBe(true);
      expect(follows(status(), screen.getByRole("searchbox"))).toBe(true);

      const toggle = screen.getByRole("button", { name: "Actions sur Note.pdf" });
      await copyNote("Fichier copié vers « /Finance ».");
      await copyNote("L'opération a échoué.");
      expect(seen.map(([message]) => message)).toEqual(["Opération en cours…", "Fichier copié vers « /Finance ».", "Opération en cours…", "L'opération a échoué."]);
      expect([seen[1][1], seen[3][1]]).toEqual([toggle, toggle]);
    });

    it("keeps room for a menu in the narrow form only, and only for those who have menus", async () => {
      const minHeight = (): string => (document.querySelector(".dex-main") as HTMLElement).style.minHeight;
      const { unmount } = render(<Explorer webUrl={WEB_URL} />);
      await screen.findByRole("button", { name: "Nouveau dossier" });
      await act(async () => {});
      expect(minHeight()).toBe("");
      resize(400);
      expect(minHeight()).toBe("30rem");
      unmount();

      jest.mocked(canManageFiles).mockClear().mockResolvedValue(false);
      render(<Explorer webUrl={WEB_URL} />);
      await screen.findByRole("button", { name: /^Dossier RH/ });
      await waitFor(() => expect(canManageFiles).toHaveBeenCalled());
      await act(async () => {});
      resize(400);
      expect(minHeight()).toBe("");
    });

    it("brings the same refusal into view again when the same reading is refused twice", async () => {
      jest.mocked(getVersions).mockRejectedValue(new ApiError(403, "HTTP 403"));
      await openRh();
      resize(400);
      for (const times of [1, 2]) {
        choose("Note.pdf", "Historique");
        await waitFor(() => expect(seen).toHaveLength(times));
        expect(seen[times - 1][0]).toBe("Vous n'avez pas le droit de modifier ce dossier.");
      }
    });

    it("never moves the page for a folder or search announcement, nor in the wide form", async () => {
      await openRh();
      await copyNote("Fichier copié vers « /Finance ».");
      expect(follows(document.querySelector(".dex-panes") as Element, status())).toBe(true);

      resize(400);
      fireEvent.change(screen.getByRole("searchbox"), { target: { value: "note" } });
      await waitFor(() => expect(status()).toHaveTextContent("1 fichier trouvé."));
      fireEvent.change(screen.getByRole("searchbox"), { target: { value: "" } });
      openRow("Contrats");
      await waitFor(() => expect(status()).toHaveTextContent("Contrats : 1 sous-dossier, 0 fichier"));
      expect(seen).toEqual([]);
    });
  });

  it("stays busy until the folders reloaded after an operation arrive, even when that reload fails", async () => {
    await openRh();
    let arrive: () => void = () => {};
    jest.mocked(listCollections).mockImplementationOnce(() => new Promise((resolve) => (arrive = () => resolve(COLLECTIONS))));
    const list = screen.getByRole("link", { name: /^Note\.pdf/ }).closest("ul") as HTMLElement;

    choose("Note.pdf", "Retirer du dossier");
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Retirer" }));
    await waitFor(() => expect(listCollections).toHaveBeenCalledTimes(2));
    expect(removeEntries).toHaveBeenCalled();
    expect(list).toHaveAttribute("aria-busy", "true");
    expect(status()).toHaveTextContent("Opération en cours…");
    expect(screen.getByRole("button", { name: "Nouveau sous-dossier" })).toBeDisabled();

    await act(async () => arrive());
    await waitFor(() => expect(status()).toHaveTextContent("Fichier retiré du dossier."));
    expect(list).toHaveAttribute("aria-busy", "false");
    expect(screen.getByRole("button", { name: "Nouveau sous-dossier" })).toBeEnabled();

    // Un rechargement en échec ne laisse pas l'explorateur occupé.
    jest.mocked(listCollections).mockRejectedValueOnce(new ApiError(500, "HTTP 500"));
    choose("Note.pdf", "Retirer du dossier");
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Retirer" }));
    await waitFor(() => expect(status()).toHaveTextContent("Fichier retiré du dossier."));
    expect(status()).not.toHaveTextContent("Opération en cours…");
  });

  it("stays busy until the files reload too, and no longer when another folder is opened meanwhile", async () => {
    await openRh();
    // Le rechargement des fichiers de RH ne répond jamais ; Finance répond.
    jest.mocked(getCollectionFiles).mockImplementation((_url, id) => (id === "rh" ? new Promise(() => {}) : Promise.resolve({ files: [], unrecognized: 0, sampleKeys: [] })));
    choose("Note.pdf", "Retirer du dossier");
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Retirer" }));
    await waitFor(() => expect(getCollectionFiles).toHaveBeenCalledTimes(2));
    await act(async () => {});
    expect(status()).toHaveTextContent("Opération en cours…");
    expect(screen.getByRole("button", { name: "Nouveau sous-dossier" })).toBeDisabled();

    fireEvent.click(within(treeitem("Finance")).getByText("Finance"));
    await waitFor(() => expect(status()).toHaveTextContent("Fichier retiré du dossier."));
    expect(screen.getByRole("button", { name: "Nouveau sous-dossier" })).toBeEnabled();
  });

  it("does not stay busy after an operation in a folder without a collection, which has no files to reload", async () => {
    jest.mocked(createFolder).mockResolvedValue(collection("paie", "/Paie"));
    render(<Explorer webUrl={WEB_URL} />);
    fireEvent.click(await screen.findByRole("button", { name: "Nouveau dossier" }));
    const dialog = screen.getByRole("dialog", { name: "Nouveau dossier" });
    fireEvent.change(within(dialog).getByLabelText("Nom du dossier"), { target: { value: "Paie" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Créer" }));
    await waitFor(() => expect(status()).toHaveTextContent("Dossier « /Paie » créé."));
    expect(screen.getByRole("button", { name: "Nouveau dossier" })).toBeEnabled();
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
