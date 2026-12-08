import { describe, expect, it } from "vitest";
import {
  applyToEmergentThread,
  applyToScenarioItem,
} from "../src/thread-outcome-application";
import { now, scenario, session } from "./reducer-fixtures";
import { emergentThread, threadOutcome } from "./thread-outcome-fixtures";

describe("thread outcome application", () => {
  it.each([
    ["achieved", "resolved"],
    ["failed", "resolved"],
    ["abandoned", "abandoned"],
    ["cold", "cold"],
  ] as const)("applies %s to an open thread as %s", (result, status) => {
    const s = session();
    const thread = emergentThread({ linkedFactIds: ["old-fact"] });
    const other = emergentThread({ id: "other" });
    s.emergentThreads = [thread, other];
    s.focusedEmergentThreadId = thread.id;
    const outcome = threadOutcome({
      result,
      supportingCommitmentIds: ["pledge"],
    });
    const dropped: string[] = [];
    applyToEmergentThread(
      s,
      thread,
      { result, reason: outcome.reason, goal: ` ${"g".repeat(260)} ` },
      outcome,
      dropped,
    );

    expect(s.emergentThreads[0]).toMatchObject({
      status,
      goal: "g".repeat(240),
      outcome,
      linkedFactIds: ["old-fact", "fact-1"],
      linkedCommitmentIds: ["pledge"],
      updatedAtTurnId: "turn-1",
    });
    expect(s.emergentThreads[1]).toBe(other);
    expect(thread.status).toBe("open");
    expect(s.focusedEmergentThreadId).toBeNull();
    expect(dropped).toEqual([]);
  });

  it("ignores repeated outcomes and reports conflicting changes to closed threads", () => {
    const s = session();
    const existing = threadOutcome();
    const thread = emergentThread({ status: "resolved", outcome: existing });
    s.emergentThreads = [thread];
    const dropped: string[] = [];
    for (const incoming of [
      threadOutcome({ result: "failed" }),
      threadOutcome({ sourceTurnId: "turn-2" }),
      threadOutcome({ result: "failed", sourceTurnId: "turn-2" }),
    ]) {
      applyToEmergentThread(
        s,
        thread,
        { result: incoming.result, reason: incoming.reason },
        incoming,
        dropped,
      );
    }
    expect(dropped).toEqual([
      "threadOutcomes: thread thread-1 already resolved",
    ]);
    expect(thread.outcome).toBe(existing);
  });

  it("records a player-visible scenario event and clears only its own focus", () => {
    const s = session();
    const item = { ...scenario(), knowledge: "heard" as const };
    s.scenarioCollection = {
      version: 1,
      items: [item],
      focusedScenarioId: item.id,
    };
    const outcome = threadOutcome({ result: "abandoned" });
    const dropped: string[] = [];
    applyToScenarioItem(
      s,
      item,
      {
        result: "abandoned",
        reason: outcome.reason,
        goal: "  Leave the compact  ",
      },
      outcome,
      "turn-1",
      now,
      dropped,
    );

    expect(item.status).toBe("abandoned");
    expect(item.goal).toBe("Leave the compact");
    expect(item.outcome).toBe(outcome);
    expect(item.events).toEqual([
      {
        id: "turn-1:outcome:1",
        kind: "status-change",
        visibility: "player",
        text: outcome.reason,
        at: now,
        turnId: "turn-1",
      },
    ]);
    expect(s.scenarioCollection.focusedScenarioId).toBeNull();
    expect(dropped).toEqual([]);
  });

  it.each([
    ["unheard", "achieved", "is unheard"],
    ["heard", "cold", "does not support cold status"],
  ] as const)(
    "rejects %s scenarios with %s outcomes",
    (knowledge, result, reason) => {
      const s = session();
      const item = { ...scenario(), knowledge };
      const before = structuredClone(item);
      const outcome = threadOutcome({ result });
      const dropped: string[] = [];
      applyToScenarioItem(
        s,
        item,
        { result, reason: outcome.reason },
        outcome,
        "turn-1",
        now,
        dropped,
      );
      expect(item).toEqual(before);
      expect(dropped).toEqual([
        `threadOutcomes: scenario scenario-1 ${reason}`,
      ]);
    },
  );

  it("preserves closed scenario outcomes on retries or conflicts", () => {
    const s = session();
    const existing = threadOutcome();
    const item = {
      ...scenario(),
      knowledge: "heard" as const,
      status: "resolved" as const,
      outcome: existing,
    };
    const dropped: string[] = [];
    for (const incoming of [
      threadOutcome(),
      threadOutcome({ result: "failed", sourceTurnId: "turn-2" }),
    ]) {
      applyToScenarioItem(
        s,
        item,
        { result: incoming.result, reason: incoming.reason },
        incoming,
        "turn-2",
        now,
        dropped,
      );
    }
    expect(item.outcome).toBe(existing);
    expect(item.events).toEqual([]);
    expect(dropped).toEqual([
      "threadOutcomes: scenario scenario-1 already resolved",
    ]);
  });

  it("keeps scenario events bounded and drops invalid event records without losing the outcome", () => {
    const s = session();
    const outcome = threadOutcome();
    const item = { ...scenario(), knowledge: "heard" as const };
    item.events = Array.from({ length: 100 }, (_, i) => ({
      id: `event-${i}`,
      kind: "status-change" as const,
      visibility: "player" as const,
      text: "Heard the lead.",
      at: now,
    }));
    const events = item.events;
    applyToScenarioItem(
      s,
      item,
      { result: "achieved", reason: outcome.reason },
      outcome,
      "turn-1",
      now,
      [],
    );
    expect(item.events).toEqual(events);
    expect(item.events).not.toBe(events);
    expect(item.outcome).toBe(outcome);

    const invalidEventItem = { ...scenario(), knowledge: "heard" as const };
    applyToScenarioItem(
      s,
      invalidEventItem,
      { result: "achieved", reason: outcome.reason },
      outcome,
      "",
      now,
      [],
    );
    expect(invalidEventItem.events).toEqual([]);
    expect(invalidEventItem.status).toBe("resolved");
  });
});
