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

  it("activates the adventure label filter and opens Explorer without triggering toggle-off traps", () => {
    const makeExplorer = (initial: string[]) => {
      const store = {
        labelFilters: new Set(initial),
        toggleLabelFilter: vi.fn((label: string, isMulti = false) => {
          if (isMulti) {
            const next = new Set(store.labelFilters);
            if (next.has(label)) next.delete(label);
            else next.add(label);
            store.labelFilters = next;
          } else if (
            store.labelFilters.has(label) &&
            store.labelFilters.size === 1
          ) {
            store.labelFilters = new Set();
          } else {
            store.labelFilters = new Set([label]);
          }
        }),
      };
      return store;
    };

    // Case 1: fresh label + closed sidebar with different tool
    const explorer1 = makeExplorer([]);
    const layout1 = {
      leftSidebarOpen: false,
      activeSidebarTool: "oracle" as const,
    };
    const res1 = filterByMaterialisedAdventureLabel(
      "adventure:the-lantern-spire",
      {
        explorerUIStore: explorer1,
        layoutUIStore: layout1,
      },
    );
    expect(res1).toEqual({
      applied: true,
      active: true,
      label: "adventure:the-lantern-spire",
    });
    expect(explorer1.labelFilters.has("adventure:the-lantern-spire")).toBe(
      true,
    );
    expect(layout1.leftSidebarOpen).toBe(true);
    expect(layout1.activeSidebarTool).toBe("explorer");

    // Case 2: label is ALREADY sole active filter + Explorer was selected while sidebar was closed
    const explorer2 = makeExplorer(["adventure:the-lantern-spire"]);
    const layout2 = {
      leftSidebarOpen: false,
      activeSidebarTool: "explorer" as const,
    };
    const res2 = filterByMaterialisedAdventureLabel(
      "adventure:the-lantern-spire",
      {
        explorerUIStore: explorer2,
        layoutUIStore: layout2,
      },
    );
    expect(res2.active).toBe(true);
    expect(explorer2.toggleLabelFilter).not.toHaveBeenCalled();
    expect(explorer2.labelFilters.has("adventure:the-lantern-spire")).toBe(
      true,
    );
    expect(layout2.leftSidebarOpen).toBe(true);
    expect(layout2.activeSidebarTool).toBe("explorer");

    // Case 3: multiple active filters including target -> narrows to sole target label
    const explorer3 = makeExplorer(["adventure:the-lantern-spire", "other"]);
    const layout3 = {
      leftSidebarOpen: true,
      activeSidebarTool: "explorer" as const,
    };
    const res3 = filterByMaterialisedAdventureLabel(
      "adventure:the-lantern-spire",
      {
        explorerUIStore: explorer3,
        layoutUIStore: layout3,
      },
    );
    expect(res3.active).toBe(true);
    expect([...explorer3.labelFilters]).toEqual([
      "adventure:the-lantern-spire",
    ]);

    // Case 4: blank label is ignored
    expect(filterByMaterialisedAdventureLabel("   ").applied).toBe(false);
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
