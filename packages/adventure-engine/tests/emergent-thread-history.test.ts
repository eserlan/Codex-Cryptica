import { describe, expect, it } from "vitest";
import { bootstrapEmergentThreadFromHistory } from "../src/emergent-thread-history";
import { exchange, turn } from "./emergent-thread-fixtures";
import { session } from "./reducer-fixtures";

describe("emergent thread history recovery", () => {
  it("recovers objective-linked turns in order with their historical places and OOC provenance", () => {
    const s = session();
    s.currentPlaceId = "current-place";
    s.visibleState.objectives = [
      { id: "obj", text: "Water gate", source: "provisional" },
    ];
    const first = turn({ id: "old-gate", playerAction: "Inspect the gate" });
    first.visiblePatch.location = {
      id: "location",
      text: "Old gate",
      placeId: "old-place",
      source: "provisional",
    };
    first.visiblePatch.knownFacts.add = [
      { id: "old-fact", text: "Gate seal", source: "provisional" },
    ];
    const second = turn({ id: "old-water", sequence: 2 });
    s.turns = [
      first,
      turn({ id: "unrelated", playerAction: "Drink ale" }),
      second,
    ];
    s.oocExchanges = [exchange()];
    const before = structuredClone(s);
    let calls = 0;
    const recovered = bootstrapEmergentThreadFromHistory(
      s,
      turn({ id: "current" }),
      ["water"],
      [],
      () => `recovered-${++calls}`,
    )!;
    expect(recovered).toMatchObject({
      id: "recovered-1",
      title: "Water gate",
      provenance: "mixed",
      createdAtTurnId: "old-gate",
      updatedAtTurnId: "old-water",
      turnCount: 2,
      linkedPlaceIds: ["old-place", "current-place"],
      linkedFactIds: ["old-fact"],
    });
    expect(calls).toBe(1);
    expect(s).toEqual(before);
  });

  it("uses play provenance when OOC questions do not establish the anchor", () => {
    const s = {
      ...session(),
      turns: [turn({ id: "old" })],
      oocExchanges: [exchange({ status: "pending" })],
    };
    expect(
      bootstrapEmergentThreadFromHistory(s, turn(), ["water"], [], () => "new")!
        .provenance,
    ).toBe("play");
  });

  it("does not create IDs for missing, unrelated, current-only or out-of-window history", () => {
    let calls = 0;
    const createId = () => `unexpected-${++calls}`;
    const current = turn();
    expect(
      bootstrapEmergentThreadFromHistory(
        session(),
        current,
        ["water"],
        [],
        createId,
      ),
    ).toBeUndefined();
    expect(
      bootstrapEmergentThreadFromHistory(
        { ...session(), turns: [current] },
        current,
        ["water"],
        [],
        createId,
      ),
    ).toBeUndefined();
    const unrelated = Array.from({ length: 12 }, (_, i) =>
      turn({ id: `unrelated-${i}`, playerAction: "Rest quietly" }),
    );
    expect(
      bootstrapEmergentThreadFromHistory(
        { ...session(), turns: unrelated },
        current,
        ["water"],
        [],
        createId,
      ),
    ).toBeUndefined();
    expect(
      bootstrapEmergentThreadFromHistory(
        { ...session(), turns: [turn({ id: "old" }), ...unrelated] },
        current,
        ["water"],
        [],
        createId,
      ),
    ).toBeUndefined();
    expect(calls).toBe(0);
  });
});
