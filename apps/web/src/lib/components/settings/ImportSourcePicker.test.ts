/** @vitest-environment jsdom */

import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/svelte";
import ImportSourcePicker from "./ImportSourcePicker.svelte";

describe("ImportSourcePicker", () => {
  const baseProps = {
    isStandalone: false,
    oracleEnabled: true,
    showResumeToast: false,
    onRestart: vi.fn(),
    onFileSelect: vi.fn(),
    onVaultFilesSelect: vi.fn(),
    masterPacks: [],
    getSubpacks: vi.fn(() => []),
    getPackImportStatus: vi.fn(),
    expandedPacks: {},
    onTogglePackExpanded: vi.fn(),
    onPackSelect: vi.fn(),
  };

  it("shows deterministic Kanka, Scabard, and Chronica guidance before file selection", () => {
    render(ImportSourcePicker, baseProps);

    expect(screen.getByText("CIF, Kanka, Scabard, and Chronica")).toBeTruthy();
    expect(
      screen.getByText(
        /Structured exports use a deterministic review and import flow/,
      ),
    ).toBeTruthy();
    expect(screen.getByText("Documents and notes")).toBeTruthy();
  });

  it("shows the Import Files drop area without switching the active vault (FR-001)", () => {
    render(ImportSourcePicker, baseProps);

    expect(screen.getByTestId("vault-files-section")).toBeTruthy();
    expect(screen.getByTestId("vault-files-dropzone")).toBeTruthy();
    expect(screen.getByText(/nothing already in this vault is/i)).toBeTruthy();
  });

  it("names both drop areas and links to the CIF guide", () => {
    render(ImportSourcePicker, baseProps);

    expect(screen.getByText("Codex and CIF files")).toBeTruthy();
    expect(screen.getByText("Notes, documents and other exports")).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "How to make a CIF file" })
        .getAttribute("href"),
    ).toMatch(/\/cif-import$/);
  });
});
