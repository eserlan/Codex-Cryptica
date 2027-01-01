/** @vitest-environment jsdom */
import { fireEvent, render, screen } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import type { OneShotMaterialiseOutcome } from "#lib/services/generators/one-shot-materialise-types.js";
import {
  filterByMaterialisedAdventureLabel,
  openMaterialisedAdventureRoot,
} from "./one-shot-completion-actions";
import OneShotSaveCompletion from "./OneShotSaveCompletion.svelte";

function makeOutcome(
  overrides: Partial<OneShotMaterialiseOutcome> = {},
): OneShotMaterialiseOutcome {
  return {
    rootEntityId: "adv-root-1",
    rootTitle: "The Lantern Spire",
    adventureLabel: "adventure:the-lantern-spire",
    packageId: "one-shot-pkg-1",
    packageHash: "sha256-1",
    createdCount: 9,
    reusedCount: 2,
    edgesCreated: 11,
    edgesSkipped: 1,
    hiddenCount: 4,
    warnings: [
      {
        code: "REUSED_ENTITY_EDGE_SKIPPED",
        message:
          "Preserved reused relationship in GM notes: Secret Patron -> Shadow Docks.",
      },
    ],
    reusedEntityIds: ["npc-1", "loc-1"],
    createdEntityIds: ["adv-root-1"],
    ...overrides,
  };
}

describe("one-shot-completion-actions", () => {
  it("opens the materialised adventure root via openSavedEntityInEditor", () => {
    const openSavedEntityInEditor = vi.fn();
    const vault = { selectedEntityId: null as string | null };
    const layout = { mainViewMode: "visualization" as const, isMobile: false };

    openMaterialisedAdventureRoot("adv-root-1", "The Lantern Spire", {
      openSavedEntityInEditor,
      layoutUIStore: layout,
      vault,
    });

    expect(openSavedEntityInEditor).toHaveBeenCalledOnce();
    const [id, title, handoffDeps] = openSavedEntityInEditor.mock.calls[0]!;
    expect(id).toBe("adv-root-1");
    expect(title).toBe("The Lantern Spire");
    expect(handoffDeps.isFocusMode).toBe(false);
    handoffDeps.selectEntity("adv-root-1");
    expect(vault.selectedEntityId).toBe("adv-root-1");

    openMaterialisedAdventureRoot("adv-root-1", "The Lantern Spire", {
      openSavedEntityInEditor,
      layoutUIStore: { mainViewMode: "focus", isMobile: false },
      vault,
    });
    expect(openSavedEntityInEditor.mock.calls[1]![2].isFocusMode).toBe(true);
  });

  it("opens the root in the entity window on routes without an entity panel", () => {
    const openEntityModal = vi.fn();
    const openSavedEntityInEditor = vi.fn();
    const vault = { selectedEntityId: null as string | null };
    openMaterialisedAdventureRoot("adv-root-1", "The Lantern Spire", {
      openSavedEntityInEditor,
      layoutUIStore: { mainViewMode: "focus", isMobile: true },
      vault,
      useEntityModal: true,
      openEntityModal,
    });
    const handoffDeps = openSavedEntityInEditor.mock.calls[0]![2];
    expect(handoffDeps.isFocusMode).toBe(false);
    handoffDeps.selectEntity("adv-root-1");
    expect(openEntityModal).toHaveBeenCalledWith("adv-root-1");
    expect(vault.selectedEntityId).toBeNull();
  });

  it("shows only the adventure label in an open Explorer, and ignores a blank label", () => {
    const explorer = { showOnlyLabel: vi.fn() };
    const layout = {
      leftSidebarOpen: false,
      activeSidebarTool: "oracle" as "oracle" | "explorer",
    };
    const deps = { explorerUIStore: explorer, layoutUIStore: layout };

    filterByMaterialisedAdventureLabel("   ", deps);
    expect(explorer.showOnlyLabel).not.toHaveBeenCalled();
    expect(layout.leftSidebarOpen).toBe(false);

    filterByMaterialisedAdventureLabel("adventure:the-lantern-spire", deps);
    expect(explorer.showOnlyLabel).toHaveBeenCalledWith(
      "adventure:the-lantern-spire",
    );
    expect(layout).toEqual({
      leftSidebarOpen: true,
      activeSidebarTool: "explorer",
    });
  });
});

describe("OneShotSaveCompletion", () => {
  it("renders title, adventure label, counts, warnings, and fires action callbacks", async () => {
    const onOpenRoot = vi.fn();
    const onFilterByLabel = vi.fn();
    const onClose = vi.fn();

    render(OneShotSaveCompletion, {
      props: {
        outcome: makeOutcome(),
        spoilerShielded: false,
        onOpenRoot,
        onFilterByLabel,
        onClose,
      },
    });

    expect(document.activeElement?.id).toBe("one-shot-completion-heading");
    const summary = screen.getByTestId("one-shot-save-completion");
    expect(summary.textContent).toContain("The Lantern Spire");
    expect(
      screen.getByTestId("one-shot-completion-label").textContent,
    ).toContain("adventure:the-lantern-spire");
    const counts = screen.getByTestId("one-shot-completion-counts");
    expect(counts.textContent).toContain("9");
    expect(counts.textContent).toContain("2");
    expect(counts.textContent).toContain("11");
    expect(counts.textContent).toContain("4");
    expect(
      screen.getByTestId("one-shot-completion-warnings").textContent,
    ).toContain("Secret Patron -> Shadow Docks");

    await fireEvent.click(
      screen.getByRole("button", { name: /Open adventure root/i }),
    );
    expect(onOpenRoot).toHaveBeenCalledOnce();

    await fireEvent.click(
      screen.getByRole("button", { name: /Filter by adventure label/i }),
    );
    expect(onFilterByLabel).toHaveBeenCalledOnce();

    await fireEvent.click(screen.getByRole("button", { name: /^Close$/i }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("masks secret/NPC/location details in completion warnings when spoilerShielded is true", () => {
    render(OneShotSaveCompletion, {
      props: {
        outcome: makeOutcome(),
        spoilerShielded: true,
        onOpenRoot: vi.fn(),
        onFilterByLabel: vi.fn(),
        onClose: vi.fn(),
      },
    });

    const warnings = screen.getByTestId("one-shot-completion-warnings");
    expect(warnings.textContent).not.toContain("Secret Patron");
    expect(warnings.textContent).not.toContain("Shadow Docks");
    expect(warnings.textContent).toContain("spoiler shield");
  });
});
