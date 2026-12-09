/** @vitest-environment jsdom */
import { beforeAll, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/svelte";
import PendingImportVaultPicker from "./PendingImportVaultPicker.svelte";

const vaults = [
  {
    id: "v1",
    name: "Default Vault",
    entityCount: 3,
    lastOpenedAt: 1_700_000_000_000,
  },
  {
    id: "v2",
    name: "Sci-Fi Campaign",
    entityCount: 1,
    lastOpenedAt: 1_700_100_000_000,
  },
];

describe("PendingImportVaultPicker", () => {
  beforeAll(() => {
    if (!Element.prototype.animate) {
      Element.prototype.animate = vi.fn().mockReturnValue({
        finished: Promise.resolve(),
        cancel: vi.fn(),
      }) as any;
    }
  });

  it("requires explicit selection and submits the chosen vault", async () => {
    const onSelectVault = vi.fn();
    const onCancel = vi.fn();

    render(PendingImportVaultPicker, {
      props: {
        vaults,
        draftTitle: "Lyra Vance",
        draftCount: 1,
        onSelectVault,
        onCancel,
      },
    });

    const dialog = screen.getByRole("dialog");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(screen.getByText(/Lyra Vance/)).toBeTruthy();
    expect(screen.getByText(/3 entries/)).toBeTruthy();
    expect(screen.getByText(/1 entry/)).toBeTruthy();

    const submit = screen.getByRole("button", { name: "Add to vault" });
    expect(submit.hasAttribute("disabled")).toBe(true);

    await fireEvent.click(
      screen.getByRole("radio", { name: /Sci-Fi Campaign/i }),
    );
    expect(submit.hasAttribute("disabled")).toBe(false);

    await fireEvent.click(submit);
    expect(onSelectVault).toHaveBeenCalledTimes(1);
    expect(onSelectVault).toHaveBeenCalledWith("v2");
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("cancels cleanly via Cancel or Escape without selecting a vault", async () => {
    const onSelectVault = vi.fn();
    const onCancel = vi.fn();

    render(PendingImportVaultPicker, {
      props: {
        vaults,
        draftTitle: "Star Cluster",
        draftCount: 4,
        onSelectVault,
        onCancel,
      },
    });

    expect(screen.getByText(/4 generated entries/)).toBeTruthy();

    await fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onSelectVault).not.toHaveBeenCalled();

    await fireEvent.keyDown(window, { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(2);
  });

  it("renders inline error alert and disables controls while submitting", () => {
    render(PendingImportVaultPicker, {
      props: {
        vaults,
        draftTitle: "Lyra Vance",
        draftCount: 1,
        isSubmitting: true,
        errorMessage: "Browser storage is full.",
        onSelectVault: vi.fn(),
        onCancel: vi.fn(),
      },
    });

    expect(screen.getByRole("alert").textContent).toContain(
      "Browser storage is full.",
    );
    expect(
      screen.getByRole("button", { name: "Cancel" }).hasAttribute("disabled"),
    ).toBe(true);
    expect(
      screen.getByRole("button", { name: /Adding/i }).hasAttribute("disabled"),
    ).toBe(true);
  });
});
