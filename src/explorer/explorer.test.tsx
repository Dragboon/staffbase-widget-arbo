import React from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";

import { Explorer } from "./explorer";
import { getCollectionFiles, listCollections, type CollectionFile } from "../api/collections";
import { ApiError } from "../api/http";
import type { CollectionSummary } from "../tree";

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

beforeEach(() => {
  jest.resetAllMocks();
});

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

    const rh = await screen.findByRole("button", { name: /^RH/ });
    expect(within(rh).getByText("1 fichier")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Finance/ })).toBeInTheDocument();
    expect(screen.getAllByRole("button")).toHaveLength(2);
    expect(screen.queryByText(/Logos|Achats/)).toBeNull();
    expect(screen.getByRole("heading", { level: 3, name: "Tous les dossiers" })).toBeInTheDocument();
    expect(filesMock).not.toHaveBeenCalled();

    fireEvent.click(rh);
    expect(await screen.findByRole("link", { name: /^Note-RH\.pdf/ })).toBeInTheDocument();
    expect(within(screen.getByRole("button", { name: /^Contrats/ })).getByText("3 fichiers")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Finance/ })).toBeNull();
    expect(screen.getByRole("heading", { level: 4, name: "RH" })).toHaveFocus();
    expect(screen.getByRole("heading", { level: 4, name: "RH" })).toHaveAttribute("aria-current", "page");
    expect(filesMock).toHaveBeenCalledWith(WEB_URL, "rh", expect.anything());

    const breadcrumb = screen.getByRole("navigation", { name: "Fil d'Ariane" });
    fireEvent.click(within(breadcrumb).getByRole("button", { name: "Tous les dossiers" }));
    expect(screen.getByRole("button", { name: /^Finance/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 4, name: "Tous les dossiers" })).toHaveFocus();
    expect(screen.queryByRole("link", { name: /^Note-RH\.pdf/ })).toBeNull();
  });

  it("opens a parent the reader cannot see without asking for its files", async () => {
    listMock.mockResolvedValue([collection("contrats", "/RH/Contrats")]);
    serveFiles({});
    render(<Explorer webUrl={WEB_URL} />);

    const rh = await screen.findByRole("button", { name: "RH" });
    fireEvent.click(rh);
    expect(screen.getByRole("button", { name: /^Contrats/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 4, name: "RH" })).toHaveFocus();
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    expect(filesMock).not.toHaveBeenCalled();
  });

  it("searches by name in the current folder and its subfolders, showing each file's folder", async () => {
    listMock.mockResolvedValue([
      collection("rh", "/RH"),
      collection("contrats", "/RH/Contrats"),
      collection("finance", "/Finance"),
    ]);
    serveFiles({ rh: ["Note.pdf"], contrats: ["Contrat-type.pdf", "Avenant.pdf"], finance: ["Contrat-fournisseur.pdf"] });
    render(<Explorer webUrl={WEB_URL} heading="-" />);

    fireEvent.click(await screen.findByRole("button", { name: /^RH/ }));
    await screen.findByRole("link", { name: /^Note\.pdf/ });
    fireEvent.change(screen.getByRole("searchbox", { name: "Rechercher un fichier dans ce dossier" }), { target: { value: "CONTRAT" } });

    const hit = await screen.findByRole("link", { name: /^Contrat-type\.pdf/ });
    expect(within(hit).getByText("/RH/Contrats")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /^Note\.pdf/ })).toBeNull();
    expect(screen.queryByRole("link", { name: /^Avenant\.pdf/ })).toBeNull();
    expect(screen.queryByText(/Contrat-fournisseur/)).toBeNull();
    expect(screen.queryByRole("button", { name: /^Contrats/ })).toBeNull();
    expect(filesMock).not.toHaveBeenCalledWith(WEB_URL, "finance", expect.anything());
    expect(screen.queryByRole("heading", { level: 3 })).toBeNull();

    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "zzz" } });
    expect(screen.getByRole("status")).toHaveTextContent("Aucun fichier trouvé.");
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
    expect(await screen.findByRole("button", { name: /^Paie/ })).toHaveTextContent("1 file");
    expect(screen.getByRole("heading", { level: 3, name: "RH" })).toBeInTheDocument();
    expect(screen.getByRole("searchbox", { name: "Search files in this folder" })).toBeInTheDocument();
    expect(filesMock).not.toHaveBeenCalled();
  });
});
