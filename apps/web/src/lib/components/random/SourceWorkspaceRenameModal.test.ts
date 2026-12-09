import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import type { RandomSource } from "random-source-engine";
import SourceWorkspaceRenameModal from "./SourceWorkspaceRenameModal.svelte";

function renderModal() {
  const onClose = vi.fn();
  render(SourceWorkspaceRenameModal, {
    props: {
      noun: "deck",
      target: { name: "Old deck" } as RandomSource,
      draft: "New deck",
      error: "",
      impact: [],
      onClose,
      onConfirm: vi.fn(),
    },
  });
  return onClose;
}

describe("SourceWorkspaceRenameModal accessibility", () => {
  it("names the dialog and keeps focus trapped through its labelled backdrop", async () => {
    const onClose = renderModal();

    const dialog = screen.getByRole("dialog", { name: "Rename deck" });
    const backdrop = screen.getByRole("button", {
      name: "Close rename deck dialog",
    });
    const input = screen.getByRole("textbox", { name: "New Name" });

    expect(dialog.contains(backdrop)).toBe(true);
    await waitFor(() => expect(document.activeElement).toBe(input));

    await fireEvent.keyDown(input, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(backdrop);

    await fireEvent.keyDown(backdrop, { key: "Tab" });
    expect(document.activeElement).toBe(input);

    await fireEvent.click(backdrop);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("closes on Escape without closing when dialog content is clicked", async () => {
    const onClose = renderModal();
    const dialog = screen.getByRole("dialog", { name: "Rename deck" });

    await fireEvent.click(screen.getByRole("heading", { name: "Rename deck" }));
    expect(onClose).not.toHaveBeenCalled();

    await fireEvent.keyDown(dialog, { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();
  });
});
