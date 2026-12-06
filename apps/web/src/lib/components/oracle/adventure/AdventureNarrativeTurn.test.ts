/** @vitest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/svelte";
import { describe, expect, it } from "vitest";
import AdventureNarrativeTurn from "./AdventureNarrativeTurn.svelte";

describe("AdventureNarrativeTurn", () => {
  it("visually separates player action, GM prose, and quoted NPC dialogue", () => {
    const { container } = render(AdventureNarrativeTurn, {
      props: {
        testId: "turn-1",
        turn: {
          playerAction: "I test the rotted plank with my boot.",
          narration: [
            "The timber groans under your weight.",
            'Maren: "Careful—the iron pins are rusted through."',
            '"Step to the left," she adds.',
          ].join("\n\n"),
        },
      },
    });

    expect(screen.getByTestId("turn-player-action").textContent).toContain(
      "I test the rotted plank with my boot.",
    );

    const prose = container.querySelectorAll('[data-segment="prose"]');
    const dialogue = container.querySelectorAll('[data-segment="dialogue"]');
    expect(prose).toHaveLength(1);
    expect(prose[0].textContent?.trim()).toBe(
      "The timber groans under your weight.",
    );
    expect(dialogue).toHaveLength(2);
    expect(dialogue[0].tagName).toBe("BLOCKQUOTE");
    expect(dialogue[0].textContent).toContain("Maren");
    expect(dialogue[0].textContent).toContain(
      '"Careful—the iron pins are rusted through."',
    );
    expect(dialogue[1].textContent).toContain('"Step to the left," she adds.');
  });

  it("omits the player action bubble when playerAction is blank", () => {
    render(AdventureNarrativeTurn, {
      props: {
        turn: {
          playerAction: "   ",
          narration: "Rain drums against the shutters.",
        },
      },
    });

    expect(screen.queryByTestId("turn-player-action")).toBeNull();
    expect(screen.getByText("Rain drums against the shutters.")).toBeTruthy();
  });

  it("renders roll mechanics in a secondary footer with collapsible dice breakdown", async () => {
    render(AdventureNarrativeTurn, {
      props: {
        turn: {
          playerAction: "I leap across the gap.",
          narration: "Your boots catch the far ledge.",
        },
        roll: {
          expression: "2d6+2",
          outcome: {
            kind: "numeric",
            value: 11,
            parts: [
              { type: "dice", value: 9, sides: 6, rolls: [4, 5] },
              { type: "modifier", value: 2 },
            ],
          },
        } as any,
      },
    });

    const mechanics = screen.getByTestId("turn-mechanics");
    expect(mechanics.textContent).toContain("2d6+2");
    expect(mechanics.textContent).toContain("11");

    const toggle = screen.getByTestId("dice-disclosure-toggle");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");

    await fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
  });
});
