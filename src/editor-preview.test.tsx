import React from "react";
import { act, render, screen, waitFor } from "@testing-library/react";

import { diagnostic, EditorPreview } from "./editor-preview";
import { canManageFiles, getCollectionFiles, listCollections } from "./api/collections";
import { buildTree, splitPath, type CollectionSummary } from "./tree";

jest.mock("./api/collections");

const collection = (name: string): CollectionSummary => ({ id: name.replace(/\W/g, "") || "x", name, accessorIds: [], adminIds: [], mediumCount: 0 });

const treeOf = (names: string[], rootPath: string) => buildTree(names.map(collection), splitPath(rootPath));

const NAMES = ["/RH", "/RH/Contrats", "/RH/Contrats/2026", "/RH/Paie", "/Finance", "Logos", "/"];

describe("diagnostic", () => {
  it("counts every folder under the root, at any depth, root excluded", () => {
    expect(diagnostic(treeOf(NAMES, "/RH"), "/RH")).toBe("3 dossier(s) visible(s) sous « /RH ».");
  });

  it("says when the root folder is not visible", () => {
    expect(diagnostic(treeOf(NAMES, "/Achats"), "/Achats")).toBe("Aucun dossier « /Achats » visible.");
  });

  it("lists the paths shared by several collections", () => {
    const tree = treeOf(["/RH/Contrats", " /RH//Contrats", "/RH / Contrats", "Logos"], "");
    expect(diagnostic(tree, "")).toBe("2 dossier(s) visible(s) sous « / ». Même chemin pour plusieurs collections : /RH/Contrats.");
  });

  it("says when no collection is a folder", () => {
    expect(diagnostic(treeOf(["Logos", "Achats / Ventes", "/"], ""), "")).toBe("Aucune collection dont le nom commence par « / ».");
  });
});

describe("EditorPreview", () => {
  it("shows the explorer and, for the editor only, the diagnostic", async () => {
    jest.mocked(listCollections).mockResolvedValue(NAMES.map(collection));
    jest.mocked(getCollectionFiles).mockResolvedValue({ files: [], unrecognized: 0, sampleKeys: [] });
    render(<EditorPreview webUrl="https://app.example.com" rootPath="/RH" />);
    expect(await screen.findByRole("button", { name: /^Dossier Contrats/ })).toBeInTheDocument();
    expect(screen.getByText(/^3 dossier\(s\) visible\(s\) sous « \/RH »\. Ce texte n'est visible que dans l'éditeur\.$/)).toBeInTheDocument();
    expect(listCollections).toHaveBeenCalledTimes(1);
    // Ni chargement ni erreur : seule l'annonce du contenu.
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(/^RH : 2 sous-dossiers, 0 fichier$/));
  });

  it("offers no management, even to someone who can manage files", async () => {
    jest.mocked(listCollections).mockResolvedValue(NAMES.map(collection));
    jest.mocked(getCollectionFiles).mockResolvedValue({ files: [], unrecognized: 0, sampleKeys: [] });
    jest.mocked(canManageFiles).mockResolvedValue(true);
    render(<EditorPreview webUrl="https://app.example.com" rootPath="/RH" />);
    await screen.findByRole("button", { name: /^Dossier Contrats/ });
    await act(async () => {});
    expect(screen.queryByRole("button", { name: "Nouveau dossier" })).toBeNull();
  });
});
