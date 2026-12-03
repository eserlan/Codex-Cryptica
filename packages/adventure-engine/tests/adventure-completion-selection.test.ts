import { describe, expect, it } from "vitest";
import { completionEventId } from "../src/adventure-completion-identity";
import { selectPendingAdventureCompletion } from "../src/adventure-completion-selection";
import type { ScenarioItem } from "../src/types";
import { scenario, session } from "./reducer-fixtures";
import {
  committedTurn,
  emergentThread,
  pendingRoll,
  threadOutcome,
} from "./thread-outcome-fixtures";

function completionSession() {
  const s = session();
  s.turns = [committedTurn()];
  s.visibleState.knownFacts = [
    { id: "fact-1", text: "The compact was sealed.", source: "provisional" },
    { id: "fact-2", text: "The sluice was reopened.", source: "provisional" },
  ];
  return s;
}

function completedScenario(
  overrides: Partial<ScenarioItem> = {},
): ScenarioItem {
  return {
    ...scenario(),
    knowledge: "heard",
    status: "resolved",
    outcome: threadOutcome(),
    ...overrides,
  };
}

describe("adventure completion selection", () => {
  it("keeps current-turn order for the panel but sorts explicit handoffs by sequence", () => {
    const s = completionSession();
    s.emergentThreads = [
      emergentThread({
        status: "resolved",
        goal: "First goal",
        outcome: threadOutcome(),
      }),
      emergentThread({
        id: "thread-2",
        status: "resolved",
        goal: "Second goal",
        outcome: threadOutcome({ sequence: 3 }),
      }),
    ];
    s.scenarioCollection = {
      version: 1,
      focusedScenarioId: null,
      items: [completedScenario({ outcome: threadOutcome({ sequence: 9 }) })],
    };
    const before = structuredClone(s);
    expect(selectPendingAdventureCompletion(s)?.targetId).toBe("thread-1");
    expect(
      selectPendingAdventureCompletion(s, { includeUnacknowledged: true })
        ?.targetId,
    ).toBe("scenario-1");
    expect(s).toEqual(before);

    s.scenarioCollection.items[0]!.outcome!.sequence = 3;
    expect(
      selectPendingAdventureCompletion(s, { includeUnacknowledged: true })
        ?.targetId,
    ).toBe("thread-2");
  });

  it("skips ineligible scenarios, older turns and mirrored completions before choosing a visible scenario", () => {
    const s = completionSession();
    s.emergentThreads = [
      emergentThread({ status: "resolved", goal: "No outcome" }),
      emergentThread({
        id: "mirror",
        status: "resolved",
        linkedScenarioId: "mirrored",
        outcome: threadOutcome(),
      }),
      emergentThread({
        id: "open",
        goal: "Still open",
        outcome: threadOutcome(),
      }),
      emergentThread({
        id: "old-thread",
        status: "resolved",
        goal: "Earlier goal",
        outcome: threadOutcome({ sourceTurnId: "turn-0" }),
      }),
      emergentThread({
        id: "invisible",
        status: "resolved",
        goal: "Invisible goal",
        outcome: threadOutcome({ supportingFactIds: [] }),
      }),
    ];
    s.scenarioCollection = {
      version: 1,
      focusedScenarioId: null,
      items: [
        completedScenario({ id: "no-outcome", outcome: undefined }),
        completedScenario({ id: "unheard", knowledge: "unheard" }),
        completedScenario({ id: "open", status: "open" }),
        completedScenario({
          id: "old",
          outcome: threadOutcome({ sourceTurnId: "turn-0" }),
        }),
        completedScenario({ id: "mirrored" }),
        completedScenario({
          id: "invisible",
          outcome: threadOutcome({ supportingFactIds: [] }),
        }),
        completedScenario({ id: "visible", goal: "  " }),
      ],
    };
    const selected = selectPendingAdventureCompletion(s);
    expect(selected?.targetId).toBe("visible");
    expect(selected?.source).toBe("scenario");
    expect(selected?.heading).toBe("The old mill");
    s.scenarioCollection.items.at(-1)!.goal = "  Secure the water compact  ";
    expect(selectPendingAdventureCompletion(s)?.heading).toBe(
      "Secure the water compact",
    );
  });

  it("suppresses exact mirrors even when their emergent goal cannot produce a panel", () => {
    const s = completionSession();
    s.emergentThreads = [
      emergentThread({
        status: "resolved",
        linkedScenarioId: "scenario-1",
        outcome: threadOutcome(),
      }),
    ];
    s.scenarioCollection = {
      version: 1,
      focusedScenarioId: null,
      items: [
        completedScenario({
          outcome: threadOutcome({
            sequence: 9,
            recordedAt: "2026-11-11T12:00:00.000Z",
            unresolvedConsequences: ["Different presentation detail"],
          }),
        }),
      ],
    };
    expect(selectPendingAdventureCompletion(s)).toBeNull();
    expect(
      selectPendingAdventureCompletion(s, { includeUnacknowledged: true }),
    ).toBeNull();
  });

  it.each([
    { reason: "A separately recorded completion." },
    { supportingFactIds: ["fact-2"] },
    { supportingCommitmentIds: ["pledge"] },
  ])(
    "keeps a scenario outcome with distinct committed identity (%#)",
    (difference) => {
      const s = completionSession();
      s.emergentThreads = [
        emergentThread({
          status: "resolved",
          linkedScenarioId: "scenario-1",
          outcome: threadOutcome(),
        }),
      ];
      s.scenarioCollection = {
        version: 1,
        focusedScenarioId: null,
        items: [completedScenario({ outcome: threadOutcome(difference) })],
      };
      expect(selectPendingAdventureCompletion(s)?.targetId).toBe("scenario-1");
      expect(
        selectPendingAdventureCompletion(s, { includeUnacknowledged: true })
          ?.targetId,
      ).toBe("scenario-1");
    },
  );

  it("keeps equal-sequence ordering and advances past acknowledged candidates", () => {
    const s = completionSession();
    s.emergentThreads = [
      emergentThread({
        status: "resolved",
        goal: "First",
        outcome: threadOutcome(),
      }),
      emergentThread({
        id: "thread-2",
        status: "resolved",
        goal: "Second",
        outcome: threadOutcome(),
      }),
    ];
    s.scenarioCollection = {
      version: 1,
      focusedScenarioId: null,
      items: [completedScenario()],
    };
    expect(
      selectPendingAdventureCompletion(s, { includeUnacknowledged: true })
        ?.targetId,
    ).toBe("thread-1");
    s.acknowledgedOutcomeIds = [
      completionEventId("emergent", "thread-1", threadOutcome()),
    ];
    expect(selectPendingAdventureCompletion(s)?.targetId).toBe("thread-2");
    expect(
      selectPendingAdventureCompletion(s, { includeUnacknowledged: true })
        ?.targetId,
    ).toBe("thread-2");
    s.acknowledgedOutcomeIds.push(
      completionEventId("emergent", "thread-2", threadOutcome()),
    );
    expect(selectPendingAdventureCompletion(s)?.targetId).toBe("scenario-1");
  });

  it("allows older unacknowledged outcomes only during explicit handoff, including without a transcript", () => {
    const s = completionSession();
    s.emergentThreads = [
      emergentThread({
        status: "resolved",
        goal: "Earlier goal",
        outcome: threadOutcome({ sourceTurnId: "turn-0" }),
      }),
    ];
    expect(selectPendingAdventureCompletion(s)).toBeNull();
    expect(
      selectPendingAdventureCompletion(s, { includeUnacknowledged: true })
        ?.targetId,
    ).toBe("thread-1");
    s.turns = [];
    expect(selectPendingAdventureCompletion(s)).toBeNull();
    expect(
      selectPendingAdventureCompletion(s, { includeUnacknowledged: true })
        ?.targetId,
    ).toBe("thread-1");
  });

  it("returns no completion for empty, archived or roll-blocked sessions in either mode", () => {
    const s = completionSession();
    expect(selectPendingAdventureCompletion(s)).toBeNull();
    expect(
      selectPendingAdventureCompletion(s, { includeUnacknowledged: true }),
    ).toBeNull();
    s.scenarioCollection = {
      version: 1,
      focusedScenarioId: null,
      items: [completedScenario()],
    };
    s.status = "archived";
    expect(selectPendingAdventureCompletion(s)).toBeNull();
    expect(
      selectPendingAdventureCompletion(s, { includeUnacknowledged: true }),
    ).toBeNull();
    s.status = "active";
    s.pendingRoll = pendingRoll();
    expect(selectPendingAdventureCompletion(s)).toBeNull();
    expect(
      selectPendingAdventureCompletion(s, { includeUnacknowledged: true }),
    ).toBeNull();
  });
});
