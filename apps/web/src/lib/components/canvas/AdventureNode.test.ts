/** @vitest-environment jsdom */

import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/svelte";

vi.mock("@xyflow/svelte", () => ({
  Handle: function HandleMock() {
    return {};
  },
  Position: { Top: "top", Bottom: "bottom", Left: "left", Right: "right" },
}));

import AdventureNodeDrawer from "./AdventureNodeDrawer.svelte";
import AdventureNodeCard from "./AdventureNode.svelte";
import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";
import { vault } from "#lib/stores/vault.svelte.js";
import type { AdventureNode as AdventureNodeType } from "generator-engine";

describe("AdventureNodeDrawer Component", () => {
  it("edits node content and triggers onSave callback", async () => {
    const onSave = vi.fn();
    const onClose = vi.fn();

    const mockNode: AdventureNodeType = {
      id: "node-loc-0",
      type: "location",
      position: { x: 100, y: 100 },
      data: {
        title: "Old Sanctuary",
        type: "location",
        description: "An abandoned shrine.",
        canLaunchDungeon: true,
      },
    };

    render(AdventureNodeDrawer, {
      props: {
        node: mockNode,
        isOpen: true,
        onClose,
        onSave,
      },
    });

    expect(screen.getByText("Edit Node: LOCATION")).toBeTruthy();

    const saveBtn = screen.getByText("Save Changes");
    await fireEvent.click(saveBtn);

    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("shows Horizon Sketch preview, passes partyChoices to onExpandHorizon, and stays open on failure", async () => {
    const onClose = vi.fn();
    const onExpandHorizon = vi
      .fn()
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);

    const horizonNode: AdventureNodeType = {
      id: "node-loc-2",
      type: "location",
      position: { x: 200, y: 200 },
      data: {
        title: "Sunken Signal Tower",
        type: "location",
        act: 2,
        detailState: "horizon",
        horizon: {
          hook: "Lantern flashes from the flooded spire.",
          stakes: "High tide seals the undercroft in three hours.",
          gate: "Harbour Master's Seal",
        },
      },
    };

    const { rerender } = render(AdventureNodeDrawer, {
      props: {
        node: horizonNode,
        isOpen: true,
        isGuest: false,
        expansionError: null,
        onClose,
        onSave: vi.fn(),
        onExpandHorizon,
      },
    });

    expect(screen.getByTestId("drawer-horizon-section")).toBeTruthy();
    expect(
      screen.getByText(/Lantern flashes from the flooded spire/),
    ).toBeTruthy();
    expect(
      screen
        .getByTestId("horizon-ai-disclosure")
        .textContent?.replace(/\s+/g, " "),
    ).toMatch(/scenario's canon.*party choices/i);

    const choices = screen.getByLabelText(/What happened so far/i);
    await fireEvent.input(choices, {
      target: { value: "Smugglers flooded the lower quay." },
    });

    await fireEvent.click(
      screen.getByRole("button", { name: /Expand on Canvas with AI/i }),
    );
    await waitFor(() => expect(onExpandHorizon).toHaveBeenCalledTimes(1));
    expect(onExpandHorizon).toHaveBeenCalledWith(
      horizonNode,
      "Smugglers flooded the lower quay.",
      true,
    );
    // Failed expansion keeps drawer open and preserves error display
    expect(onClose).not.toHaveBeenCalled();

    await rerender({
      node: horizonNode,
      isOpen: true,
      isGuest: false,
      expansionError: "Network timeout",
      onClose,
      onSave: vi.fn(),
      onExpandHorizon,
    });
    expect(screen.getByRole("alert").textContent).toContain("Network timeout");

    // Second attempt succeeds via Expand Locally -> closes drawer cleanly
    await fireEvent.click(
      screen.getByRole("button", { name: /Expand Locally/i }),
    );
    await waitFor(() => expect(onExpandHorizon).toHaveBeenCalledTimes(2));
    expect(onExpandHorizon).toHaveBeenLastCalledWith(
      horizonNode,
      "Smugglers flooded the lower quay.",
      false,
    );
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  });

  it("clears partyChoices when canvasKey changes even for matching node IDs, while preserving it across nodes on the same canvas", async () => {
    const horizonA: AdventureNodeType = {
      id: "node-loc-2",
      type: "location",
      position: { x: 200, y: 200 },
      data: {
        title: "Sunken Signal Tower",
        type: "location",
        act: 2,
        detailState: "horizon",
        horizon: {
          hook: "Lantern flashes from the flooded spire.",
          stakes: "High tide seals the undercroft.",
        },
      },
    };
    const horizonB: AdventureNodeType = {
      ...horizonA,
      id: "node-npc-3",
      type: "npc",
      data: {
        ...horizonA.data,
        type: "npc",
        title: "Harbour Broker",
      },
    };
    const onExpandHorizon = vi.fn().mockResolvedValue(false);

    const { rerender } = render(AdventureNodeDrawer, {
      props: {
        node: horizonA,
        canvasKey: "vault-1:canvas-a",
        isOpen: true,
        onClose: vi.fn(),
        onSave: vi.fn(),
        onExpandHorizon,
      },
    });

    const input = screen.getByLabelText(
      /What happened so far/i,
    ) as HTMLTextAreaElement;
    await fireEvent.input(input, {
      target: { value: "Party bribed the watch." },
    });
    expect(input.value).toBe("Party bribed the watch.");

    // Switching to another node on the SAME canvas keeps partyChoices
    await rerender({
      node: horizonB,
      canvasKey: "vault-1:canvas-a",
      isOpen: true,
      onClose: vi.fn(),
      onSave: vi.fn(),
      onExpandHorizon,
    });
    expect(input.value).toBe("Party bribed the watch.");

    // Switching Canvas (even back to same node ID) clears partyChoices
    await rerender({
      node: horizonA,
      canvasKey: "vault-1:canvas-b",
      isOpen: true,
      onClose: vi.fn(),
      onSave: vi.fn(),
      onExpandHorizon,
    });
    expect(input.value).toBe("");
    await fireEvent.click(
      screen.getByRole("button", { name: /Expand Locally/i }),
    );
    expect(onExpandHorizon).toHaveBeenCalledWith(horizonA, "", false);
  });

  it("disables remote AI expansion when AI is disabled while keeping Expand Locally active", () => {
    const horizonNode: AdventureNodeType = {
      id: "node-loc-2",
      type: "location",
      position: { x: 200, y: 200 },
      data: {
        title: "Sunken Signal Tower",
        type: "location",
        act: 2,
        detailState: "horizon",
        horizon: {
          hook: "Lantern flashes from the flooded spire.",
          stakes: "High tide seals the undercroft in three hours.",
        },
      },
    };
    discoveryPolicyStore.aiDisabled = true;
    try {
      render(AdventureNodeDrawer, {
        props: {
          node: horizonNode,
          isOpen: true,
          isGuest: false,
          onClose: vi.fn(),
          onSave: vi.fn(),
          onExpandHorizon: vi.fn(),
        },
      });
      expect(
        (
          screen.getByRole("button", {
            name: /Expand on Canvas with AI/i,
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(true);
      expect(
        (
          screen.getByRole("button", {
            name: /Expand Locally/i,
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(false);
    } finally {
      discoveryPolicyStore.aiDisabled = false;
    }
  });

  it("hides Horizon sketch and expansion controls for guest sessions", () => {
    const horizonNode: AdventureNodeType = {
      id: "node-loc-2",
      type: "location",
      position: { x: 200, y: 200 },
      data: {
        title: "Sunken Signal Tower",
        type: "location",
        act: 2,
        detailState: "horizon",
        horizon: {
          hook: "Lantern flashes from the flooded spire.",
          stakes: "High tide seals the undercroft.",
          gate: "Harbour Seal",
        },
      },
    };

    render(AdventureNodeDrawer, {
      props: {
        node: horizonNode,
        isOpen: true,
        isGuest: true,
        onClose: vi.fn(),
        onSave: vi.fn(),
        onExpandHorizon: vi.fn(),
      },
    });

    expect(screen.queryByTestId("drawer-horizon-section")).toBeNull();
    expect(
      screen.queryByText(/Lantern flashes from the flooded spire/),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: /Expand on Canvas/i }),
    ).toBeNull();
  });
});

describe("AdventureNode Horizon styling & guest visibility", () => {
  it("renders Horizon badge and preview on unexpanded nodes and hides Expand trigger for guests", async () => {
    const onExpandHorizon = vi.fn();
    const horizonData: AdventureNodeType["data"] = {
      title: "Flooded Spire",
      type: "location",
      act: 3,
      detailState: "horizon",
      horizon: {
        hook: "Bell rings underwater at midnight.",
        stakes: "Rival syndicate steals the astrolabe.",
        gate: "Tide Key",
      },
    };

    const guestSpy = vi.spyOn(vault, "isGuest", "get").mockReturnValue(false);
    try {
      const { rerender } = render(AdventureNodeCard, {
        props: { data: horizonData, onExpandHorizon },
      });
      expect(
        screen.getByTestId("adventure-node-horizon-badge").textContent,
      ).toContain("Act 3 · Horizon");
      expect(
        screen.getByText(/Bell rings underwater at midnight/),
      ).toBeTruthy();

      await fireEvent.click(
        screen.getByRole("button", { name: /Expand Horizon/i }),
      );
      expect(onExpandHorizon).toHaveBeenCalledOnce();

      guestSpy.mockReturnValue(true);
      await rerender({
        data: { ...horizonData, secret: "Hidden guest secret" },
        isGuest: true,
        onExpandHorizon,
      });
      expect(
        screen.queryByRole("button", { name: /Expand Horizon/i }),
      ).toBeNull();
      expect(screen.queryByTestId("adventure-node-horizon-badge")).toBeNull();
      expect(
        screen.queryByText(/Bell rings underwater at midnight/),
      ).toBeNull();
      expect(
        screen.queryByText(/Rival syndicate steals the astrolabe/),
      ).toBeNull();
      expect(screen.queryByText(/Tide Key/)).toBeNull();
      expect(screen.queryByText(/Hidden guest secret/)).toBeNull();
    } finally {
      guestSpy.mockRestore();
    }
  });
});
