import React from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";

import { Explorer } from "./explorer";
import { getCollectionFiles, listAllCollections, listCollections, type CollectionFile } from "../api/collections";
import { ApiError } from "../api/http";
import type { CollectionSummary } from "../tree";
import { expectNeutralButtons } from "../../test/neutral-buttons";

jest.mock("../api/collections");

const listMock = jest.mocked(listCollections);
const filesMock = jest.mocked(getCollectionFiles);

const WEB_URL = "https://app.example.com";

const collection = (id: string, name: string, mediumCount = 0): CollectionSummary => ({ id, name, accessorIds: [], adminIds: [], mediumCount });

const file = (name: string): CollectionFile => ({
  id: name,
  name,
  url: `${WEB_URL}/api/media/${name}`,
  mimeType: null,
  size: null,
  date: null,
  thumbnail: null,
});

/** Fichiers rendus par `getCollectionFiles`, par identifiant de collection. */
const serveFiles = (byId: Record<string, string[]>): void => {
  filesMock.mockImplementation(async (_url, id) => ({ files: (byId[id] ?? []).map(file), unrecognized: 0, sampleKeys: [] }));
};

const allMock = jest.mocked(listAllCollections);

beforeEach(() => {
  jest.resetAllMocks();
  // Parents absents : manquants, pas illisibles.
  allMock.mockResolvedValue([]);
});

const TREE = [collection("rh", "/RH", 1), collection("contrats", "/RH/Contrats"), collection("c2026", "/RH/Contrats/2026"), collection("finance", "/Finance")];

const treeitem = (name: string): HTMLElement => screen.getByRole("treeitem", { name });

/** Clic sur le nom d'un dossier de l'arbre (le clic sur la ligne ouvre, celui sur le chevron déplie). */
const clickTreeitem = (name: string): boolean => fireEvent.click(within(treeitem(name)).getByText(name));

let resize: (width: number) => void = () => {};
class FakeResizeObserver {
  constructor(callback: ResizeObserverCallback) {
    resize = (width) => act(() => callback([{ contentRect: { width } } as ResizeObserverEntry], this as unknown as ResizeObserver));
  }
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

describe("Explorer", () => {
  it("lists the folders under the root, opens one, and goes back from the breadcrumb", async () => {
    listMock.mockResolvedValue([
      collection("rh", "/RH", 1),
      collection("contrats", "/RH/Contrats", 3),
      collection("finance", "/Finance"),
      collection("logos", "Logos"),
      collection("ventes", "Achats / Ventes"),
      collection("slash", "/"),
    ]);
    serveFiles({ rh: ["Note-RH.pdf"], contrats: ["Contrat-type.pdf"] });
    render(<Explorer webUrl={WEB_URL} />);

    const rh = await screen.findByRole("button", { name: /^Dossier RH/ });
    expect(within(rh).getByText("1 fichier")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Dossier Finance/ })).toBeInTheDocument();
    expect(screen.getAllByRole("button")).toHaveLength(2);
    expect(screen.queryByText(/Logos|Achats/)).toBeNull();
    expect(screen.getByRole("heading", { level: 3, name: "Tous les dossiers" })).toBeInTheDocument();
    expect(filesMock).not.toHaveBeenCalled();

    fireEvent.click(rh);
    expect(await screen.findByRole("link", { name: /^Note-RH\.pdf/ })).toBeInTheDocument();
    expect(within(screen.getByRole("button", { name: /^Dossier Contrats/ })).getByText("3 fichiers")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Dossier Finance/ })).toBeNull();
    expect(screen.getByRole("heading", { level: 4, name: "RH" })).toHaveFocus();
    expect(screen.getByRole("heading", { level: 4, name: "RH" })).toHaveAttribute("aria-current", "page");
    expect(filesMock).toHaveBeenCalledWith(WEB_URL, "rh", expect.anything());

    const breadcrumb = screen.getByRole("navigation", { name: "Fil d'Ariane" });
    fireEvent.click(within(breadcrumb).getByRole("button", { name: "Tous les dossiers" }));
    expect(screen.getByRole("button", { name: /^Dossier Finance/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 4, name: "Tous les dossiers" })).toHaveFocus();
    expect(screen.queryByRole("link", { name: /^Note-RH\.pdf/ })).toBeNull();
  });

  it("hides a folder whose parent exists but cannot be read, as if reading were inherited; keeps one whose parent is missing", async () => {
    const shown = [collection("a2026", "/Achats/2026"), collection("finance", "/Finance")];
    listMock.mockResolvedValue([collection("visible", "/Secret/Visible"), ...shown]);
    allMock.mockResolvedValue([collection("secret", "/Secret"), collection("visible", "/Secret/Visible"), ...shown]);
    serveFiles({});
    render(<Explorer webUrl={WEB_URL} />);
    await screen.findByRole("button", { name: /^Dossier Achats/ });
    expect(screen.queryByText("Secret")).toBeNull();
    expect(screen.queryByText("Visible")).toBeNull();
  });

  it("hides every folder under an absent parent when the full list cannot be read, and reads it only when needed", async () => {
    listMock.mockResolvedValue([collection("a2026", "/Achats/2026"), collection("finance", "/Finance")]);
    allMock.mockRejectedValue(new ApiError(403, "no"));
    serveFiles({});
    const { unmount } = render(<Explorer webUrl={WEB_URL} />);
    await screen.findByRole("button", { name: /^Dossier Finance/ });
    expect(screen.queryByText("Achats")).toBeNull();
    unmount();

    allMock.mockClear();
    listMock.mockResolvedValue([collection("finance", "/Finance"), collection("rh", "/RH"), collection("contrats", "/RH/Contrats")]);
    render(<Explorer webUrl={WEB_URL} />);
    await screen.findByRole("button", { name: /^Dossier Finance/ });
    expect(allMock).not.toHaveBeenCalled();
  });

  it("opens a parent missing on the platform without asking for its files", async () => {
    listMock.mockResolvedValue([collection("contrats", "/RH/Contrats")]);
    serveFiles({});
    render(<Explorer webUrl={WEB_URL} />);

    const rh = await screen.findByRole("button", { name: "Dossier RH" });
    fireEvent.click(rh);
    expect(screen.getByRole("button", { name: /^Dossier Contrats/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 4, name: "RH" })).toHaveFocus();
    // Ni chargement ni erreur : seule l'annonce du contenu.
    expect(screen.getByRole("status")).toHaveTextContent(/^RH : 1 sous-dossier, 0 fichier$/);
    expect(filesMock).not.toHaveBeenCalled();
  });

  it("announces the open folder's content, then the number of search hits", async () => {
    listMock.mockResolvedValue(TREE);
    serveFiles({ rh: ["Note-RH.pdf"], contrats: ["Contrat-type.pdf"] });
    render(<Explorer webUrl={WEB_URL} />);

    fireEvent.click(await screen.findByRole("button", { name: /^Dossier RH/ }));
    await screen.findByRole("link", { name: /^Note-RH\.pdf/ });
    expect(within(screen.getByRole("status")).getByText("RH : 1 sous-dossier, 1 fichier")).toHaveClass("dex-hidden");

    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "contrat" } });
    await screen.findByRole("link", { name: /^Contrat-type\.pdf/ });
    expect(within(screen.getByRole("status")).getByText("1 fichier trouvé.")).toHaveClass("dex-hidden");
    expect(screen.getByRole("status")).not.toHaveTextContent("sous-dossier");
  });

  it("searches by name in the current folder and its subfolders, showing each file's folder", async () => {
    listMock.mockResolvedValue([
      collection("rh", "/RH"),
      collection("contrats", "/RH/Contrats"),
      collection("finance", "/Finance"),
    ]);
    serveFiles({ rh: ["Note.pdf"], contrats: ["Contrat-type.pdf", "Avenant.pdf"], finance: ["Contrat-fournisseur.pdf"] });
    render(<Explorer webUrl={WEB_URL} heading="-" />);

    fireEvent.click(await screen.findByRole("button", { name: /^Dossier RH/ }));
    await screen.findByRole("link", { name: /^Note\.pdf/ });
    fireEvent.change(screen.getByRole("searchbox", { name: "Rechercher un fichier dans ce dossier" }), { target: { value: "CONTRAT" } });

    const hit = await screen.findByRole("link", { name: /^Contrat-type\.pdf/ });
    expect(within(hit).getByText("/RH/Contrats")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /^Note\.pdf/ })).toBeNull();
    expect(screen.queryByRole("link", { name: /^Avenant\.pdf/ })).toBeNull();
    expect(screen.queryByText(/Contrat-fournisseur/)).toBeNull();
    expect(screen.queryByRole("button", { name: /^Dossier Contrats/ })).toBeNull();
    expect(filesMock).not.toHaveBeenCalledWith(WEB_URL, "finance", expect.anything());
    expect(screen.queryByRole("heading", { level: 3 })).toBeNull();

    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "zzz" } });
    expect(screen.getByRole("status")).toHaveTextContent("Aucun fichier trouvé.");
  });

  it("shows the loading, empty and no-result messages in the open folder's pane, and announces each one once", async () => {
    let arrive: () => void = () => {};
    listMock.mockResolvedValue(TREE);
    filesMock.mockImplementation(() => new Promise((resolve) => (arrive = () => resolve({ files: [], unrecognized: 0, sampleKeys: [] }))));
    const { container } = render(<Explorer webUrl={WEB_URL} />);
    /** La copie visible est dans le volet, muette ; celle de la zone d'annonce est masquée. */
    const expectMessage = (text: string): void => {
      expect(within(container.querySelector(".dex-main") as HTMLElement).getByText(text)).toHaveAttribute("aria-hidden", "true");
      expect(within(screen.getByRole("status")).getByText(text)).toHaveClass("dex-hidden");
    };
    expectMessage("Chargement…");

    await screen.findByRole("tree");
    clickTreeitem("Finance");
    expectMessage("Chargement…");
    await act(async () => arrive());
    expectMessage("Ce dossier est vide.");
    expect(container.querySelector(".dex-main")).not.toHaveTextContent("Chargement…");

    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "zzz" } });
    await act(async () => arrive());
    expectMessage("Aucun fichier trouvé.");
  });

  it("says so when the folders cannot be loaded", async () => {
    listMock.mockRejectedValue(new ApiError(403, "HTTP 403"));
    render(<Explorer webUrl={WEB_URL} />);
    expect(await screen.findByText("Les fichiers ne peuvent pas être affichés.")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Les fichiers ne peuvent pas être affichés.");
  });

  it("speaks English on an English page and titles the widget after its root folder", async () => {
    listMock.mockResolvedValue([collection("paie", "/RH/Paie", 1)]);
    render(<Explorer webUrl={WEB_URL} rootPath="/RH" pageLanguage="en-US" />);
    expect(await screen.findByRole("button", { name: /^Folder Paie/ })).toHaveTextContent("1 file");
    expect(screen.getByRole("heading", { level: 3, name: "RH" })).toBeInTheDocument();
    // Racine réglée dans Studio : dépliée au premier affichage, comme la racine par défaut.
    expect(within(screen.getByRole("tree", { name: "Folders" })).getByRole("treeitem", { name: "RH" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("searchbox", { name: "Search files in this folder" })).toBeInTheDocument();
    expect(filesMock).not.toHaveBeenCalled();
  });
});

describe("Explorer layout", () => {
  it("shows the folder tree beside the open folder and opens a folder from the tree without moving the focus", async () => {
    listMock.mockResolvedValue(TREE);
    serveFiles({ rh: ["Note-RH.pdf"] });
    render(<Explorer webUrl={WEB_URL} />);

    const tree = await screen.findByRole("tree", { name: "Dossiers" });
    // Ordre de buildTree : Finance avant RH.
    expect(within(tree).getAllByRole("treeitem")).toEqual([treeitem("Tous les dossiers"), treeitem("Finance"), treeitem("RH")]);
    expect(treeitem("Tous les dossiers")).toHaveAttribute("aria-selected", "true");

    act(() => treeitem("RH").focus());
    clickTreeitem("RH");
    expect(await screen.findByRole("link", { name: /^Note-RH\.pdf/ })).toBeInTheDocument();
    expect(treeitem("RH")).toHaveAttribute("aria-selected", "true");
    expect(treeitem("RH")).toHaveAttribute("aria-expanded", "true");
    expect(treeitem("RH")).toHaveFocus();
    expect(screen.getByRole("heading", { level: 4, name: "RH" })).not.toHaveFocus();
    expectNeutralButtons(screen.getByTestId("document-explorer"));
  });

  it("opens a subfolder from the list or an ancestor from the breadcrumb and focuses its title", async () => {
    listMock.mockResolvedValue(TREE);
    serveFiles({ rh: ["Note-RH.pdf"], contrats: ["Contrat-type.pdf"] });
    render(<Explorer webUrl={WEB_URL} />);

    fireEvent.click(await screen.findByRole("button", { name: /^Dossier RH/ }));
    await screen.findByRole("link", { name: /^Note-RH\.pdf/ });
    // RH replié au chevron : ouvrir Contrats doit déplier ses parents.
    fireEvent.click(treeitem("RH").querySelector(".dex-tree-chevron") as HTMLElement);
    expect(treeitem("RH")).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(screen.getByRole("button", { name: /^Dossier Contrats/ }));
    expect(screen.getByRole("heading", { level: 4, name: "Contrats" })).toHaveFocus();
    expect(treeitem("RH")).toHaveAttribute("aria-expanded", "true");
    expect(treeitem("Contrats")).toHaveAttribute("aria-selected", "true");
    await screen.findByRole("link", { name: /^Contrat-type\.pdf/ });

    fireEvent.click(within(screen.getByRole("navigation", { name: "Fil d'Ariane" })).getByRole("button", { name: "Tous les dossiers" }));
    expect(screen.getByRole("heading", { level: 4, name: "Tous les dossiers" })).toHaveFocus();
    expect(treeitem("Tous les dossiers")).toHaveAttribute("aria-selected", "true");
  });

  it("shows a folder opened from the tree from its top", async () => {
    listMock.mockResolvedValue(TREE);
    serveFiles({ rh: ["Note-RH.pdf"] });
    const { container } = render(<Explorer webUrl={WEB_URL} />);
    fireEvent.click(await screen.findByRole("button", { name: /^Dossier RH/ }));
    await screen.findByRole("link", { name: /^Note-RH\.pdf/ });
    const pane = container.querySelector(".dex-main") as HTMLElement;
    pane.scrollTop = 300;

    clickTreeitem("Tous les dossiers");
    expect(pane.scrollTop).toBe(0);
  });

  it("clears the search when another folder is opened", async () => {
    listMock.mockResolvedValue(TREE);
    serveFiles({ rh: ["Note-RH.pdf"], contrats: ["Contrat-type.pdf"], finance: ["Budget.pdf"] });
    render(<Explorer webUrl={WEB_URL} />);

    fireEvent.click(await screen.findByRole("button", { name: /^Dossier RH/ }));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "contrat" } });
    await screen.findByRole("link", { name: /^Contrat-type\.pdf/ });

    clickTreeitem("Finance");
    expect(screen.getByRole("searchbox")).toHaveValue("");
    expect(await screen.findByRole("link", { name: /^Budget\.pdf/ })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /^Contrat-type\.pdf/ })).toBeNull();
  });

  describe("with a measured width", () => {
    beforeEach(() => {
      globalThis.ResizeObserver = FakeResizeObserver as unknown as typeof ResizeObserver;
    });
    afterEach(() => {
      delete (globalThis as { ResizeObserver?: unknown }).ResizeObserver;
    });

    it("folds the tree behind a button when the block is narrower than 600 px", async () => {
      listMock.mockResolvedValue(TREE);
      serveFiles({ finance: ["Budget.pdf"] });
      render(<Explorer webUrl={WEB_URL} />);
      await screen.findByRole("tree");

      resize(400);
      expect(screen.queryByRole("tree")).toBeNull();
      // Une seule navigation : le bouton montre le chemin, seul le titre du dossier ouvert reste.
      expect(screen.queryByRole("navigation", { name: "Fil d'Ariane" })).toBeNull();
      expect(screen.getByRole("heading", { level: 4, name: "Tous les dossiers" })).toBeInTheDocument();
      const choose = screen.getByRole("button", { name: /^Changer de dossier/ });
      expect(choose).toHaveAccessibleName("Changer de dossier, dossier ouvert : Tous les dossiers");
      expect(choose).toHaveAttribute("aria-expanded", "false");

      fireEvent.click(choose);
      expect(choose).toHaveAttribute("aria-expanded", "true");
      expect(document.getElementById(choose.getAttribute("aria-controls") ?? "")).toContainElement(screen.getByRole("tree"));
      expect(treeitem("Tous les dossiers")).toHaveFocus();

      clickTreeitem("Finance");
      expect(screen.queryByRole("tree")).toBeNull();
      expect(screen.getByRole("heading", { level: 4, name: "Finance" })).toHaveFocus();
      expect(choose).toHaveAccessibleName("Changer de dossier, dossier ouvert : Finance");
      await screen.findByRole("link", { name: /^Budget\.pdf/ });

      fireEvent.click(choose);
      expect(treeitem("Finance")).toHaveFocus();
      fireEvent.keyDown(treeitem("Finance"), { key: "Escape" });
      expect(screen.queryByRole("tree")).toBeNull();
      expect(choose).toHaveFocus();
      expect(choose).toHaveAttribute("aria-expanded", "false");
      expectNeutralButtons(screen.getByTestId("document-explorer"));
    });

    it("keeps the open folder and the unfolded folders when the width crosses the threshold", async () => {
      listMock.mockResolvedValue(TREE);
      serveFiles({ contrats: ["Contrat-type.pdf"] });
      render(<Explorer webUrl={WEB_URL} />);
      await screen.findByRole("tree");
      clickTreeitem("RH");
      clickTreeitem("Contrats");
      await screen.findByRole("link", { name: /^Contrat-type\.pdf/ });

      resize(400);
      fireEvent.click(screen.getByRole("button", { name: "Changer de dossier, dossier ouvert : RH › Contrats" }));
      expect(treeitem("RH")).toHaveAttribute("aria-expanded", "true");
      expect(treeitem("Contrats")).toHaveAttribute("aria-selected", "true");
      expect(treeitem("Contrats")).toHaveFocus();

      resize(800);
      expect(screen.queryByRole("button", { name: /^Changer de dossier/ })).toBeNull();
      expect(screen.getByRole("navigation", { name: "Fil d'Ariane" })).toBeInTheDocument();
      expect(screen.getByRole("heading", { level: 4, name: "Contrats" })).toBeInTheDocument();
      expect(treeitem("RH")).toHaveAttribute("aria-expanded", "true");
    });
  });
});
