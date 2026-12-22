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

  it("uses scalable 17px/1.6 left-aligned reading typography, subdued Oracle label, and boxless dialogue", () => {
    const { container } = render(AdventureNarrativeTurn, {
      props: {
        turn: {
          playerAction: "Ask the guard.",
          narration: [
            "Rain hits the awning.",
            '"Show the seal," the guard says.',
          ].join("\n\n"),
        },
      },
    });

    const wrapper = screen.getByTestId("turn-narration");
    expect(wrapper.className).toContain("space-y-[0.9em]");
    expect(wrapper.className).toContain("text-left");

    const label = screen.getByText("Oracle");
    expect(label.className).toContain("text-xs");
    expect(label.className).toContain("font-medium");
    expect(label.className).toContain("text-theme-text/85");

    const prose = container.querySelector('[data-segment="prose"]')!;
    expect(prose.className).toContain("text-[1.0625rem]");
    expect(prose.className).toContain("leading-[1.6]");

    const dialogue = container.querySelector('[data-segment="dialogue"]')!;
    expect(dialogue.className).toContain("text-[1.0625rem]");
    expect(dialogue.className).toContain("leading-[1.6]");
    expect(dialogue.className).not.toContain("bg-theme-surface");
  });

  it("formats an unbroken market square turn without mutating turn.narration and skips length splits while streaming", () => {
    const original =
      '"Bring the petition to the west gate," the guard says. He glances at Ildra. "The sergeant signs first." "And the clerk?" the clerk asks.';
    const turn = { playerAction: "Listen.", narration: original };

    const { container } = render(AdventureNarrativeTurn, {
      props: { turn },
    });
    expect(turn.narration).toBe(original);
    expect(
      container.querySelectorAll('[data-segment="dialogue"]'),
    ).toHaveLength(3);

    const longUnbroken = `${"Rain slicks the cobbles of the market square beside the damp petition board. ".repeat(7).trim()}`;
    const streamed = render(AdventureNarrativeTurn, {
      props: {
        turn: { playerAction: "Wait.", narration: longUnbroken },
        streaming: true,
      },
    });
    expect(
      streamed.container.querySelectorAll('[data-segment="prose"]'),
    ).toHaveLength(1);
  });
});
