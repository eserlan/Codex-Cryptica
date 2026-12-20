import { describe, expect, it, vi } from "vitest";
import {
  deriveSoloLibraryActions,
  resolveSoloGuestReturnHref,
} from "./solo-adventure-menu.js";

describe("deriveSoloLibraryActions", () => {
  it("omits unavailable actions when nothing is supported yet", () => {
    expect(deriveSoloLibraryActions({})).toEqual([]);
    expect(
      deriveSoloLibraryActions({
        continueAdventure: { available: false, onSelect: vi.fn() },
        startNew: { available: false, onSelect: vi.fn() },
        chooseAdventure: { available: false, onSelect: vi.fn() },
        surpriseMe: { available: false, onSelect: vi.fn() },
      }),
    ).toEqual([]);
  });

  it("renders all supported actions in canonical order with Continue primary", () => {
    const onContinue = vi.fn();
    const onStart = vi.fn();
    const onChoose = vi.fn();
    const onSurprise = vi.fn();

    const actions = deriveSoloLibraryActions({
      surpriseMe: { available: true, onSelect: onSurprise },
      chooseAdventure: { available: true, onSelect: onChoose },
      startNew: { available: true, onSelect: onStart },
      continueAdventure: {
        available: true,
        title: " The Drowned March ",
        location: " Lantern Road ",
        onSelect: onContinue,
      },
    });

    expect(actions.map((a) => a.id)).toEqual([
      "continue",
      "start-new",
      "choose-adventure",
      "surprise-me",
    ]);
    expect(actions[0]).toMatchObject({
      id: "continue",
      label: "Continue",
      description: "Pick up “The Drowned March” where you left off.",
      meta: "Lantern Road",
      primary: true,
      icon: "icon-[lucide--play]",
    });
    expect(actions[1]).toMatchObject({ id: "start-new", primary: false });
    expect(actions[2]).toMatchObject({
      id: "choose-adventure",
      primary: false,
    });
    expect(actions[3]).toMatchObject({ id: "surprise-me", primary: false });
  });

  it("promotes Start a new adventure to primary when Continue is unavailable", () => {
    const actions = deriveSoloLibraryActions({
      startNew: { available: true, onSelect: vi.fn() },
      surpriseMe: { available: true, onSelect: vi.fn() },
    });

    expect(actions.map((a) => [a.id, a.primary])).toEqual([
      ["start-new", true],
      ["surprise-me", false],
    ]);
  });

  it("falls back cleanly when Continue has blank title or location", () => {
    const actions = deriveSoloLibraryActions({
      continueAdventure: {
        available: true,
        title: "   ",
        location: "  ",
        onSelect: vi.fn(),
      },
    });

    expect(actions[0]?.description).toBe("Resume your adventure in progress.");
    expect(actions[0]?.meta).toBeUndefined();
  });
});

describe("resolveSoloGuestReturnHref", () => {
  it("returns encoded guest vault URL when publishId is present", () => {
    expect(resolveSoloGuestReturnHref("", "pub-123")).toBe("/guest/pub-123");
    expect(resolveSoloGuestReturnHref("/codex/", "a/b c")).toBe(
      "/codex/guest/a%2Fb%20c",
    );
  });

  it("falls back to /play when publishId is missing or blank", () => {
    expect(resolveSoloGuestReturnHref("", null)).toBe("/play");
    expect(resolveSoloGuestReturnHref("", "   ")).toBe("/play");
    expect(resolveSoloGuestReturnHref("/codex///", undefined)).toBe(
      "/codex/play",
    );
  });
});
