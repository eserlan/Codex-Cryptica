import { describe, expect, it } from "vitest";
import {
  createEmergentThread,
  mergeIntoThread,
} from "../src/emergent-thread-updates";
import { commitment, thread, turn } from "./emergent-thread-fixtures";
import { session } from "./reducer-fixtures";

describe("emergent thread record updates", () => {
  it("creates independent empty records with the original turn identity", () => {
    const created = createEmergentThread("new", "Water compact", "turn-3");
    expect(created).toMatchObject({
      id: "new",
      title: "Water compact",
      status: "open",
      provenance: "play",
      createdAtTurnId: "turn-3",
      updatedAtTurnId: "turn-3",
      turnCount: 0,
    });
    created.linkedFactIds.push("fact");
    expect(
      createEmergentThread("other", "Other", "turn-4").linkedFactIds,
    ).toEqual([]);
  });

  it("merges turn evidence and GM developments without mutating the record", () => {
    const s = {
      ...session(),
      currentPlaceId: "current-place",
      causalCommitments: [commitment()],
    };
    const t = turn({
      id: "turn-2",
      playerAction: "Ask about the water compact",
      provisionalFactIds: ["provisional"],
    });
    t.visiblePatch.knownFacts.add = [
      { id: "known", text: "Broken gate", source: "provisional" },
    ];
    t.visiblePatch.knownFacts.update = [
      { id: "updated", text: "Water seal", source: "provisional" },
    ];
    t.hiddenPatch.gmThreads.add = [
      { id: "gm", text: "Secret development", status: "hidden" },
    ];
    const original = thread();
    const updated = mergeIntoThread(
      original,
      t,
      s,
      ["water", "gate"],
      ["clerk"],
      ["commitment-water", "missing"],
      "historic-place",
    );
    expect(updated).toMatchObject({
      topicTokens: ["water", "compact", "gate"],
      linkedPersonIds: ["clerk"],
      linkedPlaceIds: ["historic-place"],
      linkedFactIds: ["provisional", "known", "updated"],
      linkedCommitmentIds: ["commitment-water", "missing"],
      openQuestions: [t.playerAction],
      knownConsequences: ["Broken gate"],
      gmOnlyDevelopments: [
        "Water seal: A hidden saboteur broke the seal.",
        "Secret development",
      ],
      createdAtTurnId: "turn-1",
      updatedAtTurnId: "turn-2",
      turnCount: 2,
    });
    expect(original.linkedFactIds).toEqual([]);
    expect(original.turnCount).toBe(1);
  });

  it("bounds every evidence collection and clips GM text to 180 characters", () => {
    const ids = Array.from({ length: 40 }, (_, i) => `id-${i}`);
    const t = turn({ provisionalFactIds: ids });
    t.visiblePatch.knownFacts.add = ids.map((id) => ({
      id,
      text: id,
      source: "provisional",
    }));
    t.hiddenPatch.gmThreads.add = ids.map((id) => ({
      id,
      text: `${id}${"x".repeat(200)}`,
      status: "hidden",
    }));
    const s = {
      ...session(),
      causalCommitments: [commitment({ summary: "x".repeat(200) })],
    };
    const original = thread({ openQuestions: ids.slice(0, 8) });
    const updated = mergeIntoThread(original, t, s, ids, ids, [
      "commitment-water",
      ...ids,
    ]);
    expect(updated.topicTokens).toHaveLength(16);
    expect(updated.linkedPersonIds).toHaveLength(24);
    expect(updated.linkedFactIds).toHaveLength(32);
    expect(updated.linkedCommitmentIds).toHaveLength(24);
    expect(updated.openQuestions).toHaveLength(8);
    expect(updated.knownConsequences).toHaveLength(12);
    expect(updated.gmOnlyDevelopments).toHaveLength(8);
    expect(
      updated.gmOnlyDevelopments.every((text) => text.length === 180),
    ).toBe(true);
  });

  it("uses the current place as fallback and leaves absent developments empty", () => {
    const t = turn({ playerAction: "Rest quietly" });
    const empty = mergeIntoThread(thread(), t, session(), [], [], []);
    expect(empty.linkedPlaceIds).toEqual([]);
    expect(empty.openQuestions).toEqual([]);
    expect(empty.gmOnlyDevelopments).toEqual([]);
    expect(
      mergeIntoThread(
        thread(),
        t,
        { ...session(), currentPlaceId: "current" },
        [],
        [],
        [],
      ).linkedPlaceIds,
    ).toEqual(["current"]);
  });
});
