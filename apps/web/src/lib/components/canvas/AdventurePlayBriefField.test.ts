/** @vitest-environment jsdom */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/svelte";
import AdventurePlayBriefField from "./AdventurePlayBriefField.svelte";
import AdventureNodeHorizonSection from "./AdventureNodeHorizonSection.svelte";

const textarea = () =>
  screen.getByLabelText(
    "What happened so far / Party choices",
  ) as HTMLTextAreaElement;

describe("AdventurePlayBriefField (#6028)", () => {
  it("pre-fills from the canvas brief and follows it until the GM types", async () => {
    const { rerender } = render(AdventurePlayBriefField, {
      props: { id: "brief", brief: "Burned: Old Mill (location)" },
    });
    expect(textarea().value).toBe("Burned: Old Mill (location)");

    await rerender({ id: "brief", brief: "Resolved: Warden (npc)" });
    expect(textarea().value).toBe("Resolved: Warden (npc)");
  });

  it("keeps GM-typed text when the brief changes, and Refresh replaces it", async () => {
    const { rerender } = render(AdventurePlayBriefField, {
      props: { id: "brief", brief: "Burned: Old Mill (location)" },
    });
    await fireEvent.input(textarea(), {
      target: { value: "The party allied with the smugglers." },
    });
    await rerender({ id: "brief", brief: "Resolved: Warden (npc)" });
    expect(textarea().value).toBe("The party allied with the smugglers.");

    await fireEvent.click(
      screen.getByRole("button", { name: /Refresh from Canvas state/ }),
    );
    expect(textarea().value).toBe("Resolved: Warden (npc)");
  });

  it("keeps existing GM text on mount and clears only pre-filled text on unmount", () => {
    const kept = render(AdventurePlayBriefField, {
      props: { id: "brief", brief: "Active: Ledger (clue)", value: "Typed" },
    });
    expect(textarea().value).toBe("Typed");
    kept.unmount();

    let bound = "";
    const prefilled = render(AdventurePlayBriefField, {
      props: {
        id: "brief",
        brief: "Active: Ledger (clue)",
        get value() {
          return bound;
        },
        set value(next: string) {
          bound = next;
        },
      },
    });
    expect(bound).toBe("Active: Ledger (clue)");
    prefilled.unmount();
    expect(bound).toBe("");
  });

  it("hides Refresh and stays empty when the canvas brief is empty", () => {
    render(AdventurePlayBriefField, { props: { id: "brief", brief: "" } });
    expect(textarea().value).toBe("");
    expect(
      screen.queryByRole("button", { name: /Refresh from Canvas state/ }),
    ).toBeNull();
  });

  it("is used by the Horizon drawer section, pre-filled from the canvas brief", async () => {
    const onExpand = vi.fn();
    render(AdventureNodeHorizonSection, {
      props: {
        node: {
          id: "node-npc-1",
          type: "npc",
          position: { x: 0, y: 0 },
          data: {
            title: "Harbour Broker",
            type: "npc",
            act: 2,
            detailState: "horizon",
            horizon: {
              hook: "A ledger goes missing.",
              stakes: "The docks riot.",
            },
          },
        },
        playBrief: "Burned: Old Mill (location, Act 1)",
        onExpand,
      },
    });
    expect(textarea().value).toBe("Burned: Old Mill (location, Act 1)");
    expect(
      screen.getByRole("button", { name: /Refresh from Canvas state/ }),
    ).toBeTruthy();
  });

  it("is hidden for guests in the Horizon section", () => {
    render(AdventureNodeHorizonSection, {
      props: {
        node: {
          id: "node-npc-1",
          type: "npc",
          position: { x: 0, y: 0 },
          data: {
            title: "Harbour Broker",
            type: "npc",
            act: 2,
            detailState: "horizon",
            horizon: {
              hook: "A ledger goes missing.",
              stakes: "The docks riot.",
            },
          },
        },
        isGuest: true,
        playBrief: "Burned: Old Mill (location, Act 1)",
        onExpand: vi.fn(),
      },
    });
    expect(
      screen.queryByLabelText("What happened so far / Party choices"),
    ).toBeNull();
    expect(document.body.textContent).not.toContain("Old Mill");
  });
});
