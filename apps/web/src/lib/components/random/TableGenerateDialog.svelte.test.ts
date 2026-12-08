import { fireEvent, render, screen } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import type { TableGenerationService } from "#lib/services/table-generation-service.js";
import TableGenerateDialog from "./TableGenerateDialog.svelte";

function renderDialog(open: boolean, entryCountInputId = "table-entry-count") {
  return render(TableGenerateDialog, {
    props: {
      open,
      entryCountInputId,
      onAccept: vi.fn(),
      onClose: vi.fn(),
      generatorService: {
        generateTableEntries: vi.fn(),
      } as unknown as TableGenerationService,
    },
  });
}

describe("TableGenerateDialog accessibility", () => {
  it("labels the entry count slider and keeps its value current", async () => {
    renderDialog(true);

    const slider = screen.getByRole("slider", {
      name: "Number of Entries:",
    });
    expect((slider as HTMLInputElement).value).toBe("10");

    await fireEvent.click(screen.getByRole("button", { name: "d20" }));

    expect(
      (
        screen.getByRole("slider", {
          name: "Number of Entries:",
        }) as HTMLInputElement
      ).value,
    ).toBe("20");
  });

  it("hides the entry count slider when the dialog is closed", () => {
    renderDialog(false);

    expect(screen.queryByRole("slider")).toBeNull();
  });

  it("keeps the entry count labels associated when two dialogs are open", () => {
    renderDialog(true, "table-editor-entry-count");
    renderDialog(true, "source-workspace-entry-count");

    expect(
      screen
        .getAllByRole("slider", { name: "Number of Entries:" })
        .map((slider) => slider.id),
    ).toEqual(["table-editor-entry-count", "source-workspace-entry-count"]);
  });
});
