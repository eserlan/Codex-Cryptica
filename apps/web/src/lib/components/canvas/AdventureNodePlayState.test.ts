/** @vitest-environment jsdom */

import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/svelte";

vi.mock("@xyflow/svelte", () => ({
  Handle: function HandleMock() {
    return {};
  },
  Position: { Top: "top", Bottom: "bottom", Left: "left", Right: "right" },
}));

import AdventureNodeCard from "./AdventureNode.svelte";
import AdventureNodeDrawer from "./AdventureNodeDrawer.svelte";
import type { AdventureNode, AdventureNodeData } from "generator-engine";

function makeData(extra: Partial<AdventureNodeData> = {}): AdventureNodeData {
  return {
    title: "Old Mill",
    type: "location",
    description: "A creaking mill.",
    ...extra,
  };
}

describe("AdventureNode play-state pill", () => {
  it("cycles the play state for GMs without bubbling the click to the canvas", async () => {
    const onPlayStateChange = vi.fn();
    const parentClick = vi.fn();
    const { container } = render(AdventureNodeCard, {
      props: {
        id: "node-1",
        isGuest: false,
        data: {
          ...makeData({ playState: "active" }),
          onPlayStateChange,
        } as never,
      },
    });
    document.addEventListener("click", parentClick);

    const pill = screen.getByTestId("adventure-node-play-state-pill");
    expect(pill.getAttribute("aria-label")).toContain("Active");
    expect(pill.getAttribute("aria-label")).toContain("Resolved");
    await fireEvent.click(pill);

    expect(onPlayStateChange).toHaveBeenCalledWith("resolved");
    expect(parentClick).not.toHaveBeenCalled();
    document.removeEventListener("click", parentClick);
    expect(
      container
        .querySelector("[data-play-state]")
        ?.getAttribute("data-play-state"),
    ).toBe("active");
  });

  it("shows the GM outcome note preview on the card", () => {
    render(AdventureNodeCard, {
      props: {
        id: "node-1",
        isGuest: false,
        data: makeData({ playState: "burned", outcomeNote: "Torched it" }),
      },
    });
    expect(
      screen.getByTestId("adventure-node-outcome-note").textContent,
    ).toContain("Torched it");
  });

  it("gives guests a read-only badge, no controls and no outcome note", () => {
    const onPlayStateChange = vi.fn();
    render(AdventureNodeCard, {
      props: {
        id: "node-1",
        isGuest: true,
        data: {
          ...makeData({
            playState: "resolved",
            outcomeNote: "GM-only spoiler",
          }),
          onPlayStateChange,
        } as never,
      },
    });
    expect(screen.queryByTestId("adventure-node-play-state-pill")).toBeNull();
    expect(
      screen.getByTestId("adventure-node-play-state-badge").textContent,
    ).toContain("Resolved");
    expect(screen.queryByTestId("adventure-node-outcome-note")).toBeNull();
    expect(screen.queryByText(/GM-only spoiler/)).toBeNull();
  });

  it("shows nothing for undiscovered nodes when read-only", () => {
    render(AdventureNodeCard, {
      props: { id: "node-1", isGuest: true, data: makeData() },
    });
    expect(screen.queryByTestId("adventure-node-play-state-badge")).toBeNull();
    expect(screen.queryByTestId("adventure-node-play-state-pill")).toBeNull();
  });
});

describe("AdventureNodeDrawer play-state section", () => {
  const node: AdventureNode = {
    id: "node-1",
    type: "location",
    position: { x: 0, y: 0 },
    data: makeData({ playState: "active", outcomeNote: "Met the miller" }),
  };

  it("selects a play state and saves a normalised outcome note", async () => {
    const onSave = vi.fn();
    render(AdventureNodeDrawer, {
      props: { node, isOpen: true, onClose: vi.fn(), onSave },
    });

    const active = screen.getByTestId("adventure-node-play-state-active");
    expect(active.getAttribute("aria-pressed")).toBe("true");
    const burned = screen.getByTestId("adventure-node-play-state-burned");
    await fireEvent.click(burned);
    expect(burned.getAttribute("aria-pressed")).toBe("true");
    expect(active.getAttribute("aria-pressed")).toBe("false");

    const input = screen.getByLabelText("Outcome note") as HTMLInputElement;
    expect(input.value).toBe("Met the miller");
    expect(input.maxLength).toBe(180);
    await fireEvent.input(input, {
      target: { value: "  Mill   burnt down  " },
    });
    await fireEvent.click(screen.getByText("Save Changes"));

    expect(onSave).toHaveBeenCalledTimes(1);
    const saved = onSave.mock.calls[0][0] as AdventureNode;
    expect(saved.data.playState).toBe("burned");
    expect(saved.data.outcomeNote).toBe("Mill burnt down");
  });

  it("clears an emptied outcome note", async () => {
    const onSave = vi.fn();
    render(AdventureNodeDrawer, {
      props: { node, isOpen: true, onClose: vi.fn(), onSave },
    });
    const input = screen.getByLabelText("Outcome note") as HTMLInputElement;
    await fireEvent.input(input, { target: { value: "   " } });
    await fireEvent.click(screen.getByText("Save Changes"));
    expect(onSave.mock.calls[0][0].data.outcomeNote).toBeUndefined();
  });

  it("hides the play-state editor from guests and leaves stored values untouched", async () => {
    const onSave = vi.fn();
    render(AdventureNodeDrawer, {
      props: { node, isOpen: true, isGuest: true, onClose: vi.fn(), onSave },
    });
    expect(
      screen.queryByTestId("adventure-node-play-state-section"),
    ).toBeNull();
    expect(screen.queryByLabelText("Outcome note")).toBeNull();
    await fireEvent.click(screen.getByText("Save Changes"));
    expect(onSave.mock.calls[0][0].data.playState).toBe("active");
  });
});
