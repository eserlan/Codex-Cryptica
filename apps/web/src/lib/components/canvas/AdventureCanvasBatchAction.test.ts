/** @vitest-environment jsdom */

import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/svelte";

vi.mock("@xyflow/svelte", () => ({
  Handle: function HandleMock() {
    return {};
  },
  Position: { Top: "top", Bottom: "bottom", Left: "left", Right: "right" },
}));

import AdventureCanvasBatchAction from "./AdventureCanvasBatchAction.svelte";
import AdventureNodeCard from "./AdventureNode.svelte";
import AdventureNodeDrawer from "./AdventureNodeDrawer.svelte";
import { adventureNodeArtworkResolver } from "#lib/services/adventure/adventure-node-artwork.js";
import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";
import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
import { vault } from "#lib/stores/vault.svelte.js";
import type { AdventureNode as AdventureNodeType } from "generator-engine";

describe("AdventureCanvasBatchAction Component (#6026)", () => {
  it("renders nothing when Act I totalCount is 0 and no status exists", () => {
    render(AdventureCanvasBatchAction, {
      props: {
        totalCount: 0,
        remainingCount: 0,
        onMaterialize: vi.fn(),
        onCancel: vi.fn(),
      },
    });
    expect(screen.queryByTestId("adventure-canvas-batch-action")).toBeNull();
  });

  it("renders batch trigger, running progress with cancel, settled state, and alerts", async () => {
    const onMaterialize = vi.fn();
    const onCancel = vi.fn();
    const onDismissStatus = vi.fn();

    const { rerender } = render(AdventureCanvasBatchAction, {
      props: {
        totalCount: 4,
        remainingCount: 3,
        onMaterialize,
        onCancel,
        onDismissStatus,
      },
    });

    expect(
      screen.getByTestId("canvas-materialize-ai-disclosure").textContent,
    ).toContain("Materialize Act I (3)");
    expect(
      screen.getByTestId("canvas-materialize-ai-disclosure").textContent,
    ).toContain("secrets and locked truth stay on your device");
    const startBtn = screen.getByTestId("canvas-materialize-act1");
    expect(startBtn.textContent).toContain("With AI");
    await fireEvent.click(startBtn);
    expect(onMaterialize).toHaveBeenCalledTimes(1);
    expect(onMaterialize).toHaveBeenLastCalledWith(true);
    await fireEvent.click(screen.getByTestId("canvas-materialize-act1-local"));
    expect(onMaterialize).toHaveBeenLastCalledWith(false);

    await rerender({
      totalCount: 4,
      remainingCount: 2,
      isRunning: true,
      progress: { done: 2, total: 4, currentTitle: "Dockyard" },
      onMaterialize,
      onCancel,
      onDismissStatus,
    });
    expect(screen.getByText(/Hydrating 2\/4: Dockyard/)).toBeTruthy();
    await fireEvent.click(screen.getByTestId("canvas-materialize-cancel"));
    expect(onCancel).toHaveBeenCalledTimes(1);

    await rerender({
      totalCount: 4,
      remainingCount: 0,
      isRunning: false,
      lastError: "Vault write failed",
      onMaterialize,
      onCancel,
      onDismissStatus,
    });
    expect(screen.getByTestId("canvas-act1-settled").textContent).toContain(
      "Act I in Vault (4)",
    );
    expect(screen.getByRole("alert").textContent).toContain(
      "Vault write failed",
    );
    await fireEvent.click(screen.getByLabelText("Dismiss error"));
    expect(onDismissStatus).toHaveBeenCalledTimes(1);
  });
});

describe("AdventureNode hydration & dungeon flow (#6026)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("hides creation CTA for guests, disables hydration for Horizon nodes, and passes openOnComplete: false on Dungeon Builder launch", async () => {
    const onHydrateNode = vi.fn(async () => "loc-entity-1");
    const openDungeonSpy = vi
      .spyOn(modalUIStore, "openGeneratorWorkflowForEntity")
      .mockImplementation(() => {});
    const openZenSpy = vi
      .spyOn(modalUIStore, "openZenMode")
      .mockImplementation(() => {});

    const locationData: AdventureNodeType["data"] = {
      type: "location",
      title: "Sunken Observatory",
      description: "Flooded brass dome.",
      canLaunchDungeon: true,
      act: 1,
      detailState: "detailed",
    };

    const { rerender } = render(AdventureNodeCard, {
      props: {
        id: "node-loc-1",
        data: locationData,
        isGuest: false,
        onHydrateNode,
      },
    });

    await fireEvent.click(screen.getByTestId("adventure-node-hydrate-btn"));
    expect(onHydrateNode).toHaveBeenCalledWith("node-loc-1", locationData, {
      openOnComplete: true,
    });

    await fireEvent.click(screen.getByText("Dungeon Builder"));
    await waitFor(() => {
      expect(onHydrateNode).toHaveBeenCalledWith("node-loc-1", locationData, {
        openOnComplete: false,
      });
      expect(openDungeonSpy).toHaveBeenCalledWith(
        "loc-entity-1",
        "dungeon-generator",
      );
    });
    expect(openZenSpy).not.toHaveBeenCalled();

    // Horizon node disables Hydrate to Vault
    await rerender({
      id: "node-horizon-1",
      data: {
        type: "location",
        title: "Act II Ruins",
        description: "Far off.",
        act: 2,
        detailState: "horizon",
      },
      isGuest: false,
      onHydrateNode,
    });
    const horizonHydrateBtn = screen.getByTestId(
      "adventure-node-hydrate-btn",
    ) as HTMLButtonElement;
    expect(horizonHydrateBtn.disabled).toBe(true);

    // Guest mode hides unlinked creation CTA
    await rerender({
      id: "node-guest-1",
      data: locationData,
      isGuest: true,
      onHydrateNode,
    });
    expect(screen.queryByTestId("adventure-node-hydrate-btn")).toBeNull();
  });

  it("standalone fallback uses secrecy-safe service and keeps secret/leverage out of entity content", async () => {
    vi.spyOn(vault, "isGuest", "get").mockReturnValue(false);
    vi.spyOn(vault, "isInitialized", "get").mockReturnValue(false);
    vi.spyOn(adventureNodeArtworkResolver, "loadCatalogue").mockResolvedValue({
      assets: [],
      aliases: {},
      usedSeedFallback: true,
    });
    const createdCalls: Array<{ type: string; title: string; data: any }> = [];
    vi.spyOn(vault, "createEntity").mockImplementation(
      async (type, title, data) => {
        createdCalls.push({ type, title, data });
        return "created-npc-99";
      },
    );
    const zenSpy = vi
      .spyOn(modalUIStore, "openZenMode")
      .mockImplementation(() => {});

    discoveryPolicyStore.aiDisabled = true;
    try {
      render(AdventureNodeCard, {
        props: {
          id: "standalone-npc",
          data: {
            type: "npc",
            title: "Archivist Lorne",
            description: "Quiet keeper of brass scrolls.",
            role: "Quest Giver",
            wants: "Recover the missing ledger",
            secret: "CANARY_SECRET_POISONED_CHALICE",
            leverage: "CANARY_LEVERAGE_BLACKMAIL_LETTER",
            act: 1,
            detailState: "detailed",
          },
          isGuest: false,
        },
      });

      await fireEvent.click(screen.getByTestId("adventure-node-hydrate-btn"));
      await waitFor(() => {
        expect(createdCalls).toHaveLength(1);
        expect(zenSpy).toHaveBeenCalledWith("created-npc-99");
      });

      expect(createdCalls[0].type).toBe("character");
      expect(createdCalls[0].data.content).not.toContain(
        "CANARY_SECRET_POISONED_CHALICE",
      );
      expect(createdCalls[0].data.content).not.toContain(
        "CANARY_LEVERAGE_BLACKMAIL_LETTER",
      );
      expect(createdCalls[0].data.lore).toContain(
        "CANARY_SECRET_POISONED_CHALICE",
      );
    } finally {
      discoveryPolicyStore.aiDisabled = false;
    }
  });
});

describe("AdventureCanvasBatchAction AI gating (#6047)", () => {
  it("disables the AI batch while AI is off but keeps local materialize", async () => {
    const onMaterialize = vi.fn();
    discoveryPolicyStore.aiDisabled = true;
    try {
      render(AdventureCanvasBatchAction, {
        props: {
          totalCount: 2,
          remainingCount: 2,
          onMaterialize,
          onCancel: vi.fn(),
        },
      });
      const aiBtn = screen.getByTestId(
        "canvas-materialize-act1",
      ) as HTMLButtonElement;
      expect(aiBtn.disabled).toBe(true);
      await fireEvent.click(aiBtn);
      expect(onMaterialize).not.toHaveBeenCalled();
      await fireEvent.click(
        screen.getByTestId("canvas-materialize-act1-local"),
      );
      expect(onMaterialize).toHaveBeenCalledWith(false);
    } finally {
      discoveryPolicyStore.aiDisabled = false;
    }
  });
});

describe("AdventureNodeDrawer Vault Hydration controls (#6026)", () => {
  it("renders kind/visibility overrides, persists them, surfaces errors, and restores focus on Escape", async () => {
    const onSave = vi.fn();
    const onClose = vi.fn();
    const onHydrateNode = vi.fn(async () => "clue-1");
    const onAfterExpandClose = vi.fn();

    const clueNode: AdventureNodeType = {
      id: "node-clue-1",
      type: "clue",
      position: { x: 0, y: 0 },
      data: {
        type: "clue",
        title: "Ciphered Ledger",
        description: "Water-stained merchant ledger.",
        act: 1,
        detailState: "detailed",
      },
    };

    const { rerender } = render(AdventureNodeDrawer, {
      props: {
        node: clueNode,
        isOpen: true,
        isGuest: false,
        hydrationError: "Offline warning check",
        onClose,
        onSave,
        onHydrateNode,
        onAfterExpandClose,
      },
    });

    expect(screen.getByTestId("drawer-hydration-section")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain(
      "Offline warning check",
    );
    expect(screen.getByTestId("hydration-ai-disclosure").textContent).toContain(
      "What leaves your device",
    );

    await fireEvent.click(screen.getByTestId("hydration-kind-option-item"));
    await fireEvent.click(
      screen.getByTestId("hydration-visibility-option-visible"),
    );
    await fireEvent.click(screen.getByTestId("drawer-hydrate-btn"));

    expect(onHydrateNode).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "node-clue-1",
      }),
      expect.objectContaining({
        hydrationKindOverride: "item",
        visibilityOverride: "visible",
        useAI: true,
      }),
    );

    await fireEvent.click(screen.getByTestId("drawer-hydrate-local-btn"));
    expect(onHydrateNode).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: "node-clue-1" }),
      expect.objectContaining({ useAI: false }),
    );

    await fireEvent.click(screen.getByText("Save Changes"));
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          hydrationKindOverride: "item",
          hydratedVisibility: "visible",
        }),
      }),
    );
    // Save closes through the same focus-restoring path as Cancel and Escape.
    await waitFor(() => {
      expect(onClose).toHaveBeenCalled();
      expect(onAfterExpandClose).toHaveBeenCalledWith("node-clue-1");
    });
    onAfterExpandClose.mockClear();

    // Stale entity warning + Re-Hydrate CTA
    await rerender({
      node: {
        ...clueNode,
        data: { ...clueNode.data, entityId: "deleted-ent-1" },
      },
      isOpen: true,
      isGuest: false,
      linkedEntityExists: false,
      onClose,
      onSave,
      onHydrateNode,
      onAfterExpandClose,
    });
    expect(screen.getByTestId("hydration-stale-warning")).toBeTruthy();
    expect(screen.getByTestId("drawer-hydrate-btn").textContent).toContain(
      "Re-Hydrate with AI",
    );

    await fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(onAfterExpandClose).toHaveBeenCalledWith("node-clue-1");
    });

    // Guest hides section
    await rerender({
      node: clueNode,
      isOpen: true,
      isGuest: true,
      onClose,
      onSave,
      onHydrateNode,
    });
    expect(screen.queryByTestId("drawer-hydration-section")).toBeNull();
  });
});
