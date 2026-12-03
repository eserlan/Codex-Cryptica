import { describe, expect, it } from "vitest";
import { reconcileThreadOutcomes } from "../src/thread-outcome-reconciliation";
import { now, scenario, session } from "./reducer-fixtures";
import { committedTurn, emergentThread } from "./thread-outcome-fixtures";

describe("thread outcome reconciliation", () => {
  it("applies a scenario proposal to both the scenario and its linked emergent thread", () => {
    const s = session();
    const item = { ...scenario(), knowledge: "heard" as const };
    s.scenarioCollection = {
      version: 1,
      items: [item],
      focusedScenarioId: item.id,
    };
    s.emergentThreads = [emergentThread({ linkedScenarioId: item.id })];
    s.visibleState.knownFacts = [
      { id: "fact-1", text: "The compact is sealed.", source: "provisional" },
    ];
    const dropped: string[] = [];
    reconcileThreadOutcomes(
      s,
      committedTurn(),
      [
        {
          scenarioId: item.id,
          result: "achieved",
          reason: "Sealed the compact.",
          supportingFactIds: ["fact-1"],
        },
      ],
      now,
      dropped,
    );

    expect(dropped).toEqual([]);
    expect(s.emergentThreads[0]!.status).toBe("resolved");
    expect(item.status).toBe("resolved");
    expect(item.outcome).toBe(s.emergentThreads[0]!.outcome);
  });

  it("supports legacy scenario IDs in threadId and rejects unknown or ungrounded proposals", () => {
    const s = session();
    const item = { ...scenario(), knowledge: "heard" as const };
    s.scenarioCollection = {
      version: 1,
      items: [item],
      focusedScenarioId: null,
    };
    const dropped: string[] = [];
    reconcileThreadOutcomes(
      s,
      committedTurn(),
      [
        { threadId: "missing", result: "achieved", reason: "Unknown." },
        { result: "cold", reason: "No target." },
        { threadId: item.id, result: "failed", reason: "No evidence." },
        { threadId: item.id, result: "abandoned", reason: "Walked away." },
      ],
      now,
      dropped,
    );
    expect(dropped).toEqual([
      "threadOutcomes: unknown target missing",
      "threadOutcomes: unknown target missing",
      "threadOutcomes: insufficient committed evidence for failed",
    ]);
    expect(item.status).toBe("abandoned");
    expect(item.outcome?.result).toBe("abandoned");
  });

  it("leaves the session untouched when proposals are absent", () => {
    const s = session();
    const before = structuredClone(s);
    const dropped: string[] = [];
    reconcileThreadOutcomes(s, committedTurn(), undefined, now, dropped);
    reconcileThreadOutcomes(s, committedTurn(), [], now, dropped);
    expect(s).toEqual(before);
    expect(dropped).toEqual([]);
  });
});
