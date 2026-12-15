import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";

import { Explorer } from "./explorer";
import { BUTTON_CSS, RESET_PROPERTIES } from "./styles";
import { getIdentity } from "../api/accessors";
import { canManageFiles, getCollectionFiles, listCollections, type CollectionFile } from "../api/collections";
import type { CollectionSummary } from "../tree";
import { expectNeutralButtons } from "../../test/neutral-buttons";

jest.mock("../api/accessors");
jest.mock("../api/collections");
jest.mock("../api/media");
jest.mock("../operations/files");
jest.mock("../operations/folders", () => ({
  ...jest.requireActual("../operations/folders"),
  createFolder: jest.fn(),
  renameFolder: jest.fn(),
  deleteFolder: jest.fn(),
}));

const WEB_URL = "https://app.example.com";
const collection = (id: string, name: string, mediumCount = 0): CollectionSummary => ({ id, name, accessorIds: [], adminIds: [], mediumCount });
const note: CollectionFile = { id: "Notepdf", name: "Note.pdf", url: `${WEB_URL}/api/media/Note.pdf`, mimeType: null, size: null, date: null, thumbnail: null };

describe("Button styles", () => {
  it("declares every property Staffbase sets on buttons, with !important, and overrides its hover, focus and active backgrounds", () => {
    const block = /\.dex-btn\{([^}]*)\}/.exec(BUTTON_CSS)?.[1] ?? "";
    for (const p of RESET_PROPERTIES) {
      expect(block).toMatch(new RegExp(`(^|;)${p}:[^;]*!important`));
    }
    expect(BUTTON_CSS).toMatch(/\.dex-btn:hover[^{]*\.dex-btn:focus[^{]*\.dex-btn:active[^{]*\{[^}]*background:[^;}]*!important/);
  });

  it("highlights a focused button for the keyboard only, not the one a dialog focuses when it opens", () => {
    expect(BUTTON_CSS).toMatch(/\.dex-btn:focus-visible[^{]*\{background:/);
    expect(BUTTON_CSS).not.toMatch(/\.dex-btn:focus(?!-visible)/);
  });

  it("uses the platform button colours, with today's colours as fallback", () => {
    expect(BUTTON_CSS).toContain("var(--sb-background-button-critical-vivid, #A32D2D)");
    expect(BUTTON_CSS).toContain("var(--sb-background-button-primary-vivid,");
  });

  it("leaves every rendered button to the dex-btn rule", async () => {
    jest.mocked(listCollections).mockResolvedValue([collection("rh", "/RH", 1)]);
    jest.mocked(getCollectionFiles).mockResolvedValue({ files: [note], unrecognized: 0, sampleKeys: [] });
    jest.mocked(canManageFiles).mockResolvedValue(true);
    jest.mocked(getIdentity).mockResolvedValue({ userId: "moi", everyoneId: "tous", admin: true, groupIds: [] });
    render(<Explorer webUrl={WEB_URL} />);
    fireEvent.click(await screen.findByRole("button", { name: /^Dossier RH/ }));
    await screen.findByRole("link", { name: /^Note\.pdf/ });
    await screen.findByRole("button", { name: "Nouveau sous-dossier" });
    fireEvent.click(screen.getByRole("button", { name: "Actions sur Note.pdf" }));
    const explorer = screen.getByTestId("document-explorer");
    expect(explorer).toHaveClass("dex");
    expectNeutralButtons(explorer);
    fireEvent.click(screen.getByRole("navigation", { name: "Fil d'Ariane" }).querySelector("button") as HTMLElement);
    fireEvent.click(await screen.findByRole("button", { name: "Nouveau dossier" }));
    expectNeutralButtons(screen.getByTestId("document-explorer"));
    expect(screen.getByRole("dialog", { hidden: true })).toBeTruthy();
  });
});
