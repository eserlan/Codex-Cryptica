import { describe, expect, it } from "vitest";
import {
  applyReviewedThreadOutcomes,
  inspectLegacyThreadOutcomeCandidates,
} from "../src/legacy-thread-outcomes";
import { now, scenario, session } from "./reducer-fixtures";
import {
  committedTurn,
  emergentThread,
  threadOutcome,
} from "./thread-outcome-fixtures";

describe("legacy outcome inspection", () => {
  it("prefers a closed linked scenario over fact heuristics regardless of thread recency", () => {
    const s = session();
    s.turns = [committedTurn({ id: "recent" })];
    const ids = Array.from({ length: 8 }, (_, i) => `fact-${i}`);
    s.emergentThreads = [
      emergentThread({
        linkedScenarioId: "scenario-1",
        linkedFactIds: ids,
        linkedCommitmentIds: ids,
      }),
    ];
    s.visibleState.knownFacts = [
      {
        id: "fact-0",
        text: "The compact was ratified.",
        source: "provisional",
      },
    ];
    const item = scenario();
    item.status = "abandoned";
    s.scenarioCollection = {
      version: 1,
      items: [item],
      focusedScenarioId: null,
    };
    const before = structuredClone(s);

    expect(inspectLegacyThreadOutcomeCandidates(s)).toEqual([
      {
        threadId: "thread-1",
        title: "The water compact",
        suggestedResult: "abandoned",
        reason: 'Linked scenario "The old mill" is abandoned.',
        supportingFactIds: ids.slice(0, 6),
        supportingCommitmentIds: ids.slice(0, 6),
      },
    ]);
    expect(s).toEqual(before);

    item.status = "resolved";
    item.outcome = threadOutcome({ reason: "The reviewed resolution." });
    expect(inspectLegacyThreadOutcomeCandidates(s)[0]).toMatchObject({
      suggestedResult: "achieved",
      reason: "The reviewed resolution.",
    });
  });

  it("uses linked resolution facts from recent open threads and ignores already recorded outcomes", () => {
    const s = session();
    s.turns = [committedTurn(), committedTurn({ id: "turn-2", sequence: 2 })];
    s.visibleState.knownFacts = [
      {
        id: "fact-1",
        text: "The compact was ratified.",
        source: "provisional",
      },
      {
        id: "fact-2",
        text: `The dispute was settled. ${"x".repeat(250)}`,
        source: "provisional",
      },
      {
        id: "unlinked",
        text: "The inquiry was completed.",
        source: "provisional",
      },
    ];
    s.emergentThreads = [
      emergentThread({
        linkedFactIds: ["fact-1", "fact-2"],
        updatedAtTurnId: "turn-2",
        linkedScenarioId: "scenario-open",
      }),
      emergentThread({ id: "stale", linkedFactIds: ["fact-1"] }),
      emergentThread({
        id: "closed",
        status: "resolved",
        linkedFactIds: ["fact-1"],
      }),
      emergentThread({
        id: "recorded",
        outcome: threadOutcome(),
        linkedFactIds: ["fact-1"],
      }),
      emergentThread({ id: "no-proof" }),
    ];
    s.scenarioCollection = {
      version: 1,
      items: [{ ...scenario(), id: "scenario-open" }],
      focusedScenarioId: null,
    };
    expect(inspectLegacyThreadOutcomeCandidates(s, 1)).toEqual([
      {
        threadId: "thread-1",
        title: "The water compact",
        suggestedResult: "achieved",
        reason: s.visibleState.knownFacts[1]!.text.slice(0, 240),
        supportingFactIds: ["fact-1", "fact-2"],
        supportingCommitmentIds: [],
      },
    ]);
  });

  it("permits inspection without transcript turns but bounds candidates to eight", () => {
    const s = session();
    expect(inspectLegacyThreadOutcomeCandidates(s)).toEqual([]);
    s.visibleState.knownFacts = [
      { id: "fact-1", text: "The compact was sealed.", source: "provisional" },
    ];
    s.emergentThreads = Array.from({ length: 10 }, (_, i) =>
      emergentThread({ id: `thread-${i}`, linkedFactIds: ["fact-1"] }),
    );
    const candidates = inspectLegacyThreadOutcomeCandidates(s);
    expect(candidates.map((candidate) => candidate.threadId)).toEqual(
      Array.from({ length: 8 }, (_, i) => `thread-${i}`),
    );
    expect(s.emergentThreads.every((thread) => thread.status === "open")).toBe(
      true,
    );
  });
});

describe("reviewed legacy outcomes", () => {
  it("remaps duplicate approvals and focus without changing the original session or transcript", () => {
    const s = session();
    s.turns = [committedTurn()];
    s.emergentThreads = [emergentThread(), emergentThread({ id: "duplicate" })];
    s.focusedEmergentThreadId = "duplicate";
    const before = structuredClone(s);
    const result = applyReviewedThreadOutcomes(
      s,
      [
        {
          threadId: "duplicate",
          result: "cold",
          reason: "Set aside after review.",
        },
        { threadId: "missing", result: "cold", reason: "Unknown thread." },
      ],
      now,
    );

    expect(result.session.emergentThreads).toHaveLength(1);
    expect(result.session.emergentThreads?.[0]).toMatchObject({
      id: "thread-1",
      status: "cold",
      outcome: { result: "cold", sourceTurnId: "turn-1" },
    });
    expect(result.session.focusedEmergentThreadId).toBeNull();
    expect(result.session.turns).toEqual(before.turns);
    expect(result.session.revision).toBe(before.revision);
    expect(result.dropped).toEqual(["threadOutcomes: unknown target missing"]);
    expect(s).toEqual(before);
  });

  it("returns rejected approvals for review when committed evidence is missing", () => {
    const s = session();
    s.turns = [committedTurn()];
    s.emergentThreads = [emergentThread()];
    const result = applyReviewedThreadOutcomes(
      s,
      [{ threadId: "thread-1", result: "achieved", reason: "Only a promise." }],
      now,
    );
    expect(result.session).toEqual(s);
    expect(result.dropped).toEqual([
      "threadOutcomes: insufficient committed evidence for achieved",
    ]);
  });

  it.each(["no-turns", "no-approvals"])(
    "returns an unchanged copy with %s",
    (condition) => {
      const s = session();
      s.emergentThreads = [
        emergentThread(),
        emergentThread({ id: "duplicate" }),
      ];
      if (condition === "no-approvals") s.turns = [committedTurn()];
      const approvals =
        condition === "no-turns"
          ? [
              {
                threadId: "thread-1",
                result: "cold" as const,
                reason: "No turn yet.",
              },
            ]
          : [];
      const result = applyReviewedThreadOutcomes(s, approvals, now);
      expect(result).toEqual({ session: s, dropped: [] });
      expect(result.session).not.toBe(s);
    },
  );
});
