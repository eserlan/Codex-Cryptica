/** @vitest-environment jsdom */

import { render, screen } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import CanvasAdventureModuleActions from "./CanvasAdventureModuleActions.svelte";

describe("CanvasAdventureModuleActions", () => {
  it("shows visible keyboard focus indicators on both actions", () => {
    render(CanvasAdventureModuleActions, {
      props: {
        onExportJson: vi.fn(),
        onSaveAndPlay: vi.fn(),
      },
    });

    expect(
      screen.getByRole("button", { name: "Export .v1.json" }).className,
    ).toContain("focus-visible:ring-2");
    expect(
      screen.getByRole("button", { name: "Save & Play Full Module" }).className,
    ).toContain("focus-visible:ring-2");
  });
});
