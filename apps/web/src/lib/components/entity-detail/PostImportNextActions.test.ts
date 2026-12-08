// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { render, fireEvent } from "@testing-library/svelte";
import PostImportNextActions from "./PostImportNextActions.svelte";
import { getPostImportActions } from "#lib/services/post-import-actions.js";

describe("PostImportNextActions", () => {
  it("renders actions and first-run orientation for a new vault", async () => {
    const actions = getPostImportActions({
      sourceGeneratorType: "dnd-npc",
      entityType: "character",
      importedCount: 1,
      aiDisabled: false,
    });
    const onAction = vi.fn();
    const onDismiss = vi.fn();

    const { getByText, getByRole, queryByText } = render(
      PostImportNextActions,
      {
        actions,
        importedCount: 1,
        isFirstRunVault: true,
        onAction,
        onDismiss,
      },
    );

    expect(getByText("Continue building")).toBeTruthy();
    expect(
      getByText("Saved locally in this browser — no account needed."),
    ).toBeTruthy();
    expect(queryByText(/entries imported/)).toBeNull();

    await fireEvent.click(getByText("Connect to a faction or place"));
    expect(onAction).toHaveBeenCalledWith(actions[0]);

    await fireEvent.click(
      getByRole("button", { name: "Dismiss next actions" }),
    );
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("shows batch count badge and omits first-run copy for existing vaults", () => {
    const actions = getPostImportActions({
      sourceGeneratorType: "point-crawl",
      entityType: "note",
      importedCount: 5,
      aiDisabled: false,
    });

    const { getByText, queryByText } = render(PostImportNextActions, {
      actions,
      importedCount: 5,
      isFirstRunVault: false,
      onAction: vi.fn(),
      onDismiss: vi.fn(),
    });

    expect(getByText("5 entries imported")).toBeTruthy();
    expect(
      queryByText("Saved locally in this browser — no account needed."),
    ).toBeNull();
  });
});
