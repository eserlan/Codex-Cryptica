import { describe, expect, it } from "vitest";
import { updateEmergentThreadsOnTurn } from "../src/emergent-thread-turn";
import { fact, thread, turn } from "./emergent-thread-fixtures";
import { session } from "./reducer-fixtures";

describe("emergent thread turn coordination", () => {
  it("creates one durable thread from a substantive turn without mutating the session", () => {
    const s = { ...session(), provisionalFacts: [fact()] };
    const t = turn({
      playerAction: "Ask about the water compact",
      provisionalFactIds: ["fact-water"],
    });
    let calls = 0;
    const created = updateEmergentThreadsOnTurn(s, t, () => `new-${++calls}`);
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({
      id: "new-1",
      title: "Water seal: Broken compact seal.",
      provenance: "play",
      linkedFactIds: ["fact-water"],
      turnCount: 1,
    });
    expect(calls).toBe(1);
    expect(s.emergentThreads).toBeUndefined();
  });

  it("does not create IDs for casual chatter or an inquiry below the emergence threshold", () => {
    let calls = 0;
    const createId = () => `unexpected-${++calls}`;
    expect(
      updateEmergentThreadsOnTurn(
        session(),
        turn({ playerAction: "Ask about the water compact" }),
        createId,
      ),
    ).toEqual([]);
    expect(
      updateEmergentThreadsOnTurn(
        session(),
        turn({ playerAction: "Ask the price of bread" }),
        createId,
      ),
    ).toEqual([]);
    expect(calls).toBe(0);
  });

  it("updates a matching thread at capacity and refuses an unrelated seventeenth case", () => {
    const s = {
      ...session(),
      emergentThreads: Array.from({ length: 16 }, (_, i) =>
        thread({ id: `thread-${i}` }),
      ),
    };
    let calls = 0;
    const createId = () => `unexpected-${++calls}`;
    const matched = updateEmergentThreadsOnTurn(
      s,
      turn({ playerAction: "Ask about the water compact" }),
      createId,
    );
    expect(matched).toHaveLength(16);
    expect(matched[0]!.turnCount).toBe(2);
    expect(matched[1]).toBe(s.emergentThreads[1]);
    s.provisionalFacts = [
      fact({ id: "bell", name: "Belfry", summary: "Stolen clapper" }),
    ];
    const unchanged = updateEmergentThreadsOnTurn(
      s,
      turn({
        playerAction: "Investigate the stolen bell",
        provisionalFactIds: ["bell"],
      }),
      createId,
    );
    expect(unchanged).toEqual(s.emergentThreads);
    expect(calls).toBe(0);
  });

  it("continues a report to the sole compatible case without adding another identity", () => {
    const s = { ...session(), emergentThreads: [thread()] };
    const report = turn({ playerAction: "Report the findings" });
    report.visiblePatch.knownFacts.add = [
      {
        id: "report",
        text: "A witness confirms the findings",
        source: "provisional",
      },
    ];
    const updated = updateEmergentThreadsOnTurn(s, report, () => "unexpected");
    expect(updated).toHaveLength(1);
    expect(updated[0]!.id).toBe("thread-water");
    expect(updated[0]!.turnCount).toBe(2);
  });

  it("backfills history only when introducing the first thread", () => {
    const s = {
      ...session(),
      turns: [turn({ id: "prior" })],
      provisionalFacts: [fact()],
    };
    const current = turn({ provisionalFactIds: ["fact-water"] });
    let calls = 0;
    const createId = () => `new-${++calls}`;
    expect(
      updateEmergentThreadsOnTurn(s, current, createId)[0]!.turnCount,
    ).toBe(2);
    const other = thread({
      id: "bell",
      title: "Belfry theft",
      topicTokens: ["bell"],
    });
    const withOther = updateEmergentThreadsOnTurn(
      { ...s, emergentThreads: [other] },
      current,
      createId,
    );
    expect(withOther).toHaveLength(2);
    expect(withOther[0]).toBe(other);
    expect(withOther[1]!.turnCount).toBe(1);
    expect(calls).toBe(2);
  });
});
