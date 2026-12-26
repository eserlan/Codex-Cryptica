/** @vitest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/svelte";
import { createRawSnippet } from "svelte";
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
    const isEnabled = vi
      .spyOn(featureFlags, "isEnabled")
      .mockReturnValue(false);

    const { unmount } = render(AdventureLiveTranscript, {
      props: { manager: manager() },
    });
    expect(peek).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
    unmount();

    isEnabled.mockImplementation((flag) => flag === "adventureArtwork");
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

  it("paginates at 40 turns, gates slot-0/early OOC exchanges, clamps orphaned OOC, resets on sessionId change, and restores scroll anchor", async () => {
    const turns = Array.from({ length: 65 }, (_, index) => ({
      sequence: index + 1,
      playerAction: `Action ${index + 1}`,
      narration: `Turn narration ${index + 1}`,
      committedAt: "2026-08-18T00:00:00.000Z",
    }));
    const oocExchanges = [
      {
        id: "ooc-slot0",
        kind: "ooc",
        afterTurnCount: 0,
        question: "Opening OOC question?",
        answer: "Opening OOC answer.",
        status: "answered",
        createdAt: "2026-08-18T00:00:00.000Z",
        updatedAt: "2026-08-18T00:00:00.000Z",
      },
      {
        id: "ooc-early",
        kind: "ooc",
        afterTurnCount: 5,
        question: "Early OOC question?",
        answer: "Early OOC answer.",
        status: "answered",
        createdAt: "2026-08-18T00:01:00.000Z",
        updatedAt: "2026-08-18T00:01:00.000Z",
      },
      {
        id: "ooc-orphan",
        kind: "ooc",
        afterTurnCount: 99,
        question: "Orphaned OOC question?",
        answer: "Orphaned OOC answer.",
        status: "answered",
        createdAt: "2026-08-18T00:02:00.000Z",
        updatedAt: "2026-08-18T00:02:00.000Z",
      },
    ];
    let scrollTop = 100;
    const container = {
      get scrollTop() {
        return scrollTop;
      },
      set scrollTop(value: number) {
        scrollTop = value;
      },
      get scrollHeight() {
        return screen.queryByText("Turn narration 1") ? 1400 : 800;
      },
    } as unknown as HTMLElement;

    const first = manager({
      session: { id: "session-1", turns, oocExchanges },
      transcript: { sessionId: "session-1", title: "Chronicle", turns },
      oocExchanges,
    });
    const { rerender } = render(AdventureLiveTranscript, {
      props: {
        manager: first,
        getScrollContainer: () => container,
      },
    });

    expect(screen.getByText("Turn narration 26")).toBeTruthy();
    expect(screen.queryByText("Turn narration 25")).toBeNull();
    expect(screen.queryByText("Opening OOC question?")).toBeNull();
    expect(screen.queryByText("Early OOC question?")).toBeNull();
    expect(screen.getByText("Orphaned OOC question?")).toBeTruthy();
    const showEarlier = screen.getByTestId("adventure-show-earlier-turns");
    expect(showEarlier.textContent).toContain("25 hidden");

    await fireEvent.click(showEarlier);
    expect(screen.getByText("Turn narration 1")).toBeTruthy();
    expect(screen.getByText("Opening OOC question?")).toBeTruthy();
    expect(screen.getByText("Early OOC question?")).toBeTruthy();
    expect(screen.queryByTestId("adventure-show-earlier-turns")).toBeNull();
    expect(scrollTop).toBe(700);

    const second = manager({
      session: { id: "session-2", turns, oocExchanges },
      transcript: { sessionId: "session-2", title: "Chronicle 2", turns },
      oocExchanges,
    });
    await rerender({
      manager: second,
      getScrollContainer: () => container,
    });
    expect(screen.queryByText("Turn narration 1")).toBeNull();
    expect(
      screen.getByTestId("adventure-show-earlier-turns").textContent,
    ).toContain("25 hidden");
  });

  it("renders latestTurnActions only on the latest committed turn before trailing OOC exchanges", () => {
    const turns = [
      {
        sequence: 1,
        playerAction: "Open the gate",
        narration: "Rust flakes off the hinges.",
        committedAt: "2026-08-18T00:00:00.000Z",
      },
      {
        sequence: 2,
        playerAction: "Step inside",
        narration: "Cold air drifts from the vault.",
        committedAt: "2026-08-18T00:01:00.000Z",
      },
    ];
    const oocExchanges = [
      {
        id: "ooc-tail",
        kind: "ooc",
        afterTurnCount: 2,
        question: "Is the air breathable?",
        answer: "Yes, though damp.",
        status: "answered",
        createdAt: "2026-08-18T00:02:00.000Z",
        updatedAt: "2026-08-18T00:02:00.000Z",
      },
    ];
    const latestTurnActions = createRawSnippet<[any]>((turn) => ({
      render: () =>
        `<div data-testid="latest-turn-actions">Actions:${turn().sequence}</div>`,
    }));

    const { rerender } = render(AdventureLiveTranscript, {
      props: {
        manager: manager({
          phase: "generating",
          draft: "Look around",
          streamedNarration: "Shadows stir ahead.",
          transcript: { sessionId: "session-1", title: "Vault", turns },
          oocExchanges,
        }),
        latestTurnActions,
      },
    });

    const actionSlots = screen.getAllByTestId("latest-turn-actions");
    expect(actionSlots).toHaveLength(1);
    expect(actionSlots[0]?.textContent).toBe("Actions:2");
    const narration = screen.getByText("Cold air drifts from the vault.");
    const oocCard = screen.getByTestId("adventure-ooc-exchange");
    expect(
      narration.compareDocumentPosition(actionSlots[0]!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      actionSlots[0]!.compareDocumentPosition(oocCard) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    // Empty transcript renders slot-0 OOC exchanges and omits latestTurnActions.
    void rerender({
      manager: manager({
        transcript: { sessionId: "session-empty", title: "Vault", turns: [] },
        oocExchanges: [{ ...oocExchanges[0]!, afterTurnCount: 0 }],
      }),
      latestTurnActions,
    });
    expect(screen.queryByTestId("latest-turn-actions")).toBeNull();
    expect(screen.getByText("Is the air breathable?")).toBeTruthy();
  });
});
