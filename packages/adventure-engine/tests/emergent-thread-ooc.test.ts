import { describe, expect, it } from "vitest";
import { syncEmergentThreadsFromOoc } from "../src/emergent-thread-ooc";
import { exchange, thread } from "./emergent-thread-fixtures";
import { session } from "./reducer-fixtures";

describe("OOC emergent thread synchronisation", () => {
  it("adds matching facts, caps collections and marks play evidence as mixed", () => {
    const existing = thread({
      linkedFactIds: Array.from({ length: 31 }, (_, i) => `fact-${i}`),
    });
    const other = thread({
      id: "other",
      title: "Bell theft",
      topicTokens: ["bell"],
    });
    const s = { ...session(), emergentThreads: [existing, other] };
    const updated = syncEmergentThreadsFromOoc(s, exchange(), [
      "new-fact",
      "over-cap",
    ])!;
    expect(updated[0]!.provenance).toBe("mixed");
    expect(updated[0]!.linkedFactIds).toHaveLength(32);
    expect(updated[0]!.linkedFactIds.at(-1)).toBe("new-fact");
    expect(updated[0]!.topicTokens).toContain("cistern");
    expect(updated[0]!.turnCount).toBe(existing.turnCount);
    expect(updated[1]).toBe(other);
    expect(existing.linkedFactIds).toHaveLength(31);
  });

  it("can match by committed fact IDs and preserves OOC provenance", () => {
    const existing = thread({ provenance: "ooc", linkedFactIds: ["fact"] });
    const s = { ...session(), emergentThreads: [existing] };
    expect(
      syncEmergentThreadsFromOoc(
        s,
        exchange({ question: "Unrelated", answer: undefined }),
        ["fact"],
      )![0]!.provenance,
    ).toBe("ooc");
  });

  it("returns the original collection when there is no evidence or open match", () => {
    const s = {
      ...session(),
      emergentThreads: [thread({ status: "resolved" })],
    };
    expect(syncEmergentThreadsFromOoc(s, exchange(), ["fact"])).toBe(
      s.emergentThreads,
    );
    expect(syncEmergentThreadsFromOoc(s, exchange(), [])).toBe(
      s.emergentThreads,
    );
    expect(
      syncEmergentThreadsFromOoc(session(), exchange(), ["fact"]),
    ).toBeUndefined();
    const empty = { ...session(), emergentThreads: [] };
    expect(syncEmergentThreadsFromOoc(empty, exchange(), ["fact"])).toBe(
      empty.emergentThreads,
    );
  });
});
