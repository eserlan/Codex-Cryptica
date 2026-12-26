import { describe, expect, it } from "vitest";
import {
  AdventureJournalState,
  scenarioUpdateToken,
  discoveryToken,
  recapToken,
} from "./adventure-journal-state.svelte.js";

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
}

describe("AdventureJournalState", () => {
  it("treats everything as unseen, then marks only the read tab as seen", () => {
    const state = new AdventureJournalState(memoryStorage());
    const discoveries = ["d1", "d2", "d3", "d4", "d5"];
    expect(state.unseenCount("a1", "discoveries", discoveries)).toBe(5);
    expect(state.unseenCount("a1", "situation", ["s1"])).toBe(1);

    state.markSeen("a1", "situation", ["s1"]);

    expect(state.unseenCount("a1", "situation", ["s1"])).toBe(0);
    expect(state.unseenCount("a1", "discoveries", discoveries)).toBe(5);

    state.markSeen("a1", "discoveries", discoveries);
    state.markSeen("a1", "situation", ["s1", "s2"]);
    expect(state.unseenCount("a1", "discoveries", [...discoveries, "d6"])).toBe(
      1,
    );
    expect(state.unseenCount("a1", "situation", ["s1", "s2"])).toBe(0);
  });

  it("remembers the last tab per adventure across instances", () => {
    const storage = memoryStorage();
    const state = new AdventureJournalState(storage);
    expect(state.lastTab("a1")).toBe("discoveries");
    state.setTab("a1", "recap");
    state.setTab("a2", "situation");

    const reloaded = new AdventureJournalState(storage);
    expect(reloaded.lastTab("a1")).toBe("recap");
    expect(reloaded.lastTab("a2")).toBe("situation");
    expect(reloaded.lastTab("a3")).toBe("discoveries");
  });

  it("ignores corrupt or unavailable storage without throwing", () => {
    const corrupt = new AdventureJournalState(
      memoryStorage({ "codex-adventure-journal:a1": "{not json" }),
    );
    expect(corrupt.lastTab("a1")).toBe("discoveries");
    expect(corrupt.unseenCount("a1", "discoveries", ["d1"])).toBe(1);

    const failing = new AdventureJournalState({
      getItem: () => null,
      setItem: () => {
        throw new Error("quota");
      },
      removeItem: () => {},
    });
    failing.markSeen("a1", "discoveries", ["d1"]);
    expect(failing.unseenCount("a1", "discoveries", ["d1"])).toBe(0);

    const none = new AdventureJournalState(null);
    none.setTab("a1", "recap");
    expect(none.lastTab("a1")).toBe("recap");
  });
});

describe("scenarioUpdateToken", () => {
  const base = {
    id: "sit-1",
    status: "open",
    secretBindings: { eventIds: { e3: "secret-1" } },
    revealedSecretIds: [] as string[],
    events: [{ id: "e1", visibility: "player" }],
  };
  const token = (overrides = {}) =>
    scenarioUpdateToken({ ...base, ...overrides } as never);

  it("changes on a new player-visible event or status, so seen items resurface", () => {
    const before = token();
    expect(token({ status: "resolved" })).not.toBe(before);
    expect(
      token({
        events: [...base.events, { id: "e2", visibility: "player" }],
      }),
    ).not.toBe(before);

    const state = new AdventureJournalState(null);
    state.markSeen("a1", "situation", [before]);
    expect(state.unseenCount("a1", "situation", [before])).toBe(0);
    expect(
      state.unseenCount("a1", "situation", [token({ status: "resolved" })]),
    ).toBe(1);
  });

  it("ignores GM-only events until their secret is revealed", () => {
    const gmEvent = { id: "e3", visibility: "gm" };
    const hidden = token({ events: [...base.events, gmEvent] });
    expect(hidden).toBe(token());
    expect(
      token({
        events: [...base.events, gmEvent],
        revealedSecretIds: ["secret-1"],
      }),
    ).not.toBe(hidden);
  });
});

describe("revision tokens", () => {
  it("resurfaces a revised non-last event reveal", () => {
    const mk = (revealed: string[]) =>
      scenarioUpdateToken({
        id: "s",
        status: "open",
        secretBindings: { eventIds: { e1: "x" } },
        revealedSecretIds: revealed,
        events: [
          { id: "e1", visibility: "gm" },
          { id: "e2", visibility: "player" },
        ],
      } as never);
    expect(mk(["x"])).not.toBe(mk([]));
    expect(mk([])).toBe(mk([]));
  });

  it("resurfaces a revised discovery under the same id, not an unchanged one", () => {
    const a = discoveryToken({ id: "f", summary: "one" } as never);
    expect(discoveryToken({ id: "f", summary: "two" } as never)).not.toBe(a);
    expect(discoveryToken({ id: "f", summary: "one" } as never)).toBe(a);
  });

  it("tracks recap changes as unread until read", () => {
    const state = new AdventureJournalState(null);
    const first = recapToken({ recentTurnSummaries: ["a"] });
    expect(state.unseenCount("a1", "recap", [first])).toBe(1);
    state.markSeen("a1", "recap", [first]);
    expect(state.unseenCount("a1", "recap", [first])).toBe(0);
    expect(
      state.unseenCount("a1", "recap", [
        recapToken({ recentTurnSummaries: ["a", "b"] }),
      ]),
    ).toBe(1);
  });
});

describe("journal persistence edge cases", () => {
  it("keeps the newly selected tab when saving fails over stale stored data", () => {
    const storage = memoryStorage({
      "codex-adventure-journal:a1": JSON.stringify({
        tab: "discoveries",
        seen: { discoveries: [], situation: [], recap: [] },
      }),
    });
    storage.setItem = () => {
      throw new Error("quota");
    };
    const state = new AdventureJournalState(storage);
    state.setTab("a1", "recap");
    expect(state.lastTab("a1")).toBe("recap");
  });

  it("never evicts a current id when history overflows", () => {
    const state = new AdventureJournalState(null);
    const old = Array.from({ length: 300 }, (_, i) => `old-${i}`);
    state.markSeen("a1", "situation", ["current", ...old]);
    state.markSeen("a1", "situation", ["current", "new-1"]);
    expect(state.unseenCount("a1", "situation", ["current", "new-1"])).toBe(0);
  });

  it("persists the character tab and parses legacy entries missing seen.character", () => {
    const storage = memoryStorage({
      "codex-adventure-journal:legacy": JSON.stringify({
        tab: "situation",
        seen: { discoveries: ["d1"], situation: ["s1"], recap: [] },
      }),
    });
    const state = new AdventureJournalState(storage);
    expect(state.lastTab("legacy")).toBe("situation");
    expect(state.unseenCount("legacy", "character", ["c1"])).toBe(1);

    state.setTab("legacy", "character");
    const reloaded = new AdventureJournalState(storage);
    expect(reloaded.lastTab("legacy")).toBe("character");
  });
});
