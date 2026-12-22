/** @vitest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defaultArtworkCatalogue } from "#lib/services/adventure/artwork/default-artwork-catalogue.js";
import { artworkPreferences } from "#lib/services/adventure/artwork/artwork-preferences.js";
import { featureFlags } from "#lib/stores/feature-flags.svelte.js";
import AdventureLiveTranscript from "./AdventureLiveTranscript.svelte";

afterEach(() => vi.restoreAllMocks());

function manager(overrides: Record<string, unknown> = {}) {
  return {
    phase: "ready",
    transcript: {
      sessionId: "session-1",
      title: "The Drowned March",
      turns: [
        {
          sequence: 1,
          playerAction: "Cross the flooded causeway",
          narration: "The water rises past your knees...",
          committedAt: "2026-08-18T00:00:00.000Z",
        },
      ],
    },
    rollHistory: [],
    ...overrides,
  } as any;
}

describe("AdventureLiveTranscript", () => {
  it("shows the opening narration without a blank player-action bubble", () => {
    const m = manager({
      transcript: {
        sessionId: "session-1",
        title: "The Drowned March",
        turns: [
          {
            sequence: 0,
            playerAction: "",
            narration: "You arrive in the mountain village.",
            committedAt: "2026-08-18T00:00:00.000Z",
          },
        ],
      },
    });
    render(AdventureLiveTranscript, { props: { manager: m } });
    expect(
      screen.getByText("You arrive in the mountain village."),
    ).toBeTruthy();
    expect(screen.queryByText("You")).toBeNull();
    expect(screen.getByText("Oracle")).toBeTruthy();
  });

  it("renders a turn's player action and narration", () => {
    render(AdventureLiveTranscript, { props: { manager: manager() } });

    expect(screen.getByText("Cross the flooded causeway")).toBeTruthy();
    expect(screen.getByText("The water rises past your knees...")).toBeTruthy();
  });

  it("renders no roll chip when the turn has no matching roll history entry", () => {
    render(AdventureLiveTranscript, { props: { manager: manager() } });

    expect(screen.queryByText(/1d20/)).toBeNull();
  });

  it("collapses a resolved roll into a compact chip on its turn", () => {
    const m = manager({
      rollHistory: [
        {
          turn: { sequence: 1 },
          resolvedRoll: {
            expression: "1d20+7",
            outcome: { kind: "numeric", value: 14 },
          },
        },
      ],
    });
    render(AdventureLiveTranscript, { props: { manager: m } });

    expect(screen.getByText(/1d20\+7/)).toBeTruthy();
    expect(screen.getByText(/14/)).toBeTruthy();
  });

  it("expands the dice behind a resolved roll (#3443)", async () => {
    const m = manager({
      rollHistory: [
        {
          turn: { sequence: 1 },
          resolvedRoll: {
            expression: "4d6kh3",
            outcome: {
              kind: "numeric",
              value: 14,
              parts: [
                {
                  type: "dice",
                  sides: 6,
                  rolls: [6, 5, 3],
                  dropped: [1],
                  value: 14,
                },
              ],
            },
          },
        },
      ],
    });
    render(AdventureLiveTranscript, { props: { manager: m } });

    await fireEvent.click(screen.getByTestId("dice-disclosure-toggle"));

    expect(
      screen.getAllByTestId("dice-kept").map((el) => el.textContent),
    ).toEqual(["6", "5", "3"]);
    expect(
      screen.getAllByTestId("dice-dropped").map((el) => el.textContent),
    ).toEqual(["1"]);
  });

  it("offers no breakdown for a resolved roll with no saved dice (negative)", () => {
    const m = manager({
      rollHistory: [
        {
          turn: { sequence: 1 },
          resolvedRoll: {
            expression: "1d20+7",
            outcome: { kind: "numeric", value: 14 },
          },
        },
      ],
    });
    render(AdventureLiveTranscript, { props: { manager: m } });

    expect(screen.queryByTestId("dice-disclosure-toggle")).toBeNull();
  });

  it("does not show a second generating indicator before narration streams", () => {
    render(AdventureLiveTranscript, {
      props: { manager: manager({ phase: "generating" }) },
    });

    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByTestId("adventure-generating-status")).toBeNull();
  });

  it("shows only the ephemeral player-safe narration while generating", () => {
    const m = manager({
      phase: "generating",
      streamedNarration: "The lantern gutters as you approach.",
    });
    render(AdventureLiveTranscript, { props: { manager: m } });
    const preview = screen.getByTestId("adventure-stream-preview");
    expect(preview.textContent).toContain(
      "The lantern gutters as you approach.",
    );
    expect(screen.queryByTestId("adventure-generating-status")).toBeNull();
  });

  it("lays the preview out like a committed turn, including the submitted action", () => {
    const m = manager({
      phase: "generating",
      draft: "Go into the alehouse",
      streamedNarration: "The door sticks, then gives.",
    });
    render(AdventureLiveTranscript, { props: { manager: m } });
    const preview = screen.getByTestId("adventure-stream-preview");
    expect(preview.textContent).toContain("You");
    expect(preview.textContent).toContain("Go into the alehouse");
    expect(preview.textContent).toContain("Oracle");
    const text = screen.getByText("The door sticks, then gives.");
    expect(text.className).toContain("text-[1.0625rem]");
    expect(text.className).toContain("leading-[1.6]");
    expect(screen.getByText("Oracle is writing…")).toBeTruthy();
  });

  it("uses the pending roll action while streaming its resolution", () => {
    const m = manager({
      phase: "generating",
      session: {
        pendingRoll: { playerAction: "Cross the guarded bridge" },
      },
      streamedNarration: "The guard lowers the spear.",
    });
    render(AdventureLiveTranscript, { props: { manager: m } });
    const preview = screen.getByTestId("adventure-stream-preview");
    expect(preview.textContent).toContain("You");
    expect(preview.textContent).toContain("Cross the guarded bridge");
    expect(preview.textContent).toContain("The guard lowers the spear.");
  });

  it("omits the You bubble when there is no submitted action", () => {
    const m = manager({
      phase: "generating",
      draft: "   ",
      streamedNarration: "Dawn breaks.",
    });
    render(AdventureLiveTranscript, { props: { manager: m } });
    expect(
      screen.getByTestId("adventure-stream-preview").textContent,
    ).not.toContain("You");
  });

  it("shows no generating indicator when the player can act", () => {
    render(AdventureLiveTranscript, { props: { manager: manager() } });

    expect(screen.queryByRole("status")).toBeNull();
  });

  it("renders a reduced-motion-safe scene transition divider when location changes between turns, even with artwork off", () => {
    const turns = [
      {
        sequence: 0,
        playerAction: "",
        narration: "Rain drums on the inn shutters.",
        committedAt: "2026-08-18T00:00:00.000Z",
        visiblePatch: {
          location: {
            id: "loc-1",
            text: "The Drowned Lantern, common room",
            source: "provisional",
          },
        },
      },
      {
        sequence: 1,
        playerAction: "Step out onto the quay",
        narration: "Salt mist clings to the pilings.",
        committedAt: "2026-08-18T00:01:00.000Z",
        visiblePatch: {
          location: {
            id: "loc-2",
            text: "Harbour Quay — north pier",
            source: "provisional",
          },
        },
      },
    ];
    const m = manager({
      transcript: {
        sessionId: "session-1",
        title: "The Drowned March",
        turns,
      },
      session: {
        turns,
        visibleState: {
          location: turns[1].visiblePatch.location,
        },
      },
    });

    render(AdventureLiveTranscript, { props: { manager: m } });

    const dividers = screen.getAllByTestId("adventure-scene-transition");
    expect(dividers).toHaveLength(1);
    expect(dividers[0]?.getAttribute("role")).toBe("separator");
    expect(dividers[0]?.getAttribute("aria-label")).toBe(
      "Scene transition: Harbour Quay",
    );
    expect(dividers[0]?.textContent).toContain("Harbour Quay");
    expect(dividers[0]?.className).toContain("motion-reduce:transition-none");
  });

  it("omits scene transition dividers when the location does not change (negative)", () => {
    const turns = [
      {
        sequence: 0,
        playerAction: "",
        narration: "You stand at the crossroads.",
        committedAt: "2026-08-18T00:00:00.000Z",
        visiblePatch: {
          location: {
            id: "loc-1",
            text: "Old Crossroads",
            source: "provisional",
          },
        },
      },
      {
        sequence: 1,
        playerAction: "Check the signpost",
        narration: "The paint has weathered away.",
        committedAt: "2026-08-18T00:01:00.000Z",
        visiblePatch: {
          location: {
            id: "loc-1",
            text: "old crossroads",
            source: "provisional",
          },
        },
      },
      {
        sequence: 2,
        playerAction: "Listen for hoofbeats",
        narration: "Only wind in the hedgerows.",
        committedAt: "2026-08-18T00:02:00.000Z",
      },
    ];
    const m = manager({
      transcript: {
        sessionId: "session-1",
        title: "The Drowned March",
        turns,
      },
      session: {
        turns,
        visibleState: {
          location: turns[0].visiblePatch.location,
        },
      },
    });

    render(AdventureLiveTranscript, { props: { manager: m } });

    expect(screen.queryByTestId("adventure-scene-transition")).toBeNull();
  });

  it("skips catalogue calls when disabled and distinguishes unloaded vs loaded empty catalogues", async () => {
    const peek = vi.spyOn(defaultArtworkCatalogue, "peek");
    const get = vi.spyOn(defaultArtworkCatalogue, "get");
    vi.spyOn(featureFlags, "isEnabled").mockReturnValue(false);

    const { unmount } = render(AdventureLiveTranscript, {
      props: { manager: manager() },
    });
    expect(peek).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
    unmount();

    vi.spyOn(featureFlags, "isEnabled").mockImplementation(
      (flag) => flag === "adventureArtwork",
    );
    vi.spyOn(artworkPreferences, "enabled", "get").mockReturnValue(true);

    // Loaded empty catalogue (`[]`) is treated as ready and does not call get().
    peek.mockReturnValue([]);
    const emptyLoaded = render(AdventureLiveTranscript, {
      props: { manager: manager() },
    });
    expect(peek).toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
    emptyLoaded.unmount();

    // Unloaded (`null`) calls get() once and treats a resolved `[]` as loaded without looping.
    peek.mockReset().mockReturnValue(null);
    get.mockReset().mockResolvedValue([]);
    const unloaded = render(AdventureLiveTranscript, {
      props: { manager: manager() },
    });
    await vi.waitFor(() => expect(get).toHaveBeenCalledTimes(1));
    unloaded.unmount();
  });
});
