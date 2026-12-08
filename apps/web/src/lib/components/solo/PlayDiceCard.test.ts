/** @vitest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import PlayDiceCard from "./PlayDiceCard.svelte";

const setup = (roll = vi.fn(() => ({ total: 7 }))) => {
  const openTools = vi.fn();
  render(PlayDiceCard, { roll, openTools });
  return { roll, openTools };
};

describe("PlayDiceCard (#5456)", () => {
  it("offers every die as a one-tap roll", () => {
    setup();
    for (const sides of [4, 6, 8, 10, 12, 20, 100]) {
      expect(
        screen.getByRole("button", { name: `Roll d${sides}` }),
      ).toBeTruthy();
    }
  });

  it("rolls the tapped die once and shows the result", async () => {
    const { roll } = setup();
    await fireEvent.click(screen.getByTestId("play-die-20"));
    expect(roll).toHaveBeenCalledExactlyOnceWith("1d20");
    expect(screen.getByTestId("play-dice-result").textContent).toContain(
      "d20 → 7",
    );
  });

  it("replaces the result when the same number comes up again", async () => {
    setup();
    const die = screen.getByTestId("play-die-4");
    const shown = () =>
      screen.getByTestId("play-dice-result").querySelector("span");
    await fireEvent.click(die);
    const first = shown();
    await fireEvent.click(die);
    expect(shown()).not.toBe(first);
    expect(shown()?.textContent).toBe("d4 → 7");
  });

  it("shows an error and keeps the previous result when a roll fails", async () => {
    const roll = vi.fn(() => ({ total: 3 }));
    setup(roll);
    await fireEvent.click(screen.getByTestId("play-die-6"));
    roll.mockImplementation(() => {
      throw new Error("boom");
    });
    await fireEvent.click(screen.getByTestId("play-die-8"));
    expect(screen.getByRole("alert").textContent).toMatch(/could not roll d8/i);
    expect(screen.getByTestId("play-dice-result").textContent).toContain(
      "d6 → 3",
    );
  });

  it.each([
    ["play-more-dice", "dice"],
    ["play-draw-decks", "decks"],
  ])(
    "opens Play Tools from %s on the %s tab without rolling",
    async (id, tab) => {
      const { roll, openTools } = setup();
      await fireEvent.click(screen.getByTestId(id));
      expect(openTools).toHaveBeenCalledExactlyOnceWith(tab);
      expect(roll).not.toHaveBeenCalled();
    },
  );
});
