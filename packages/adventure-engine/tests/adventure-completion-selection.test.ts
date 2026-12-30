import { describe, expect, it } from "vitest";
import { completionEventId } from "../src/adventure-completion-identity";
import { selectPendingAdventureCompletion } from "../src/adventure-completion-selection";
import { compileAdventureToJsonV1 } from "../src/adventure-json";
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

  it("selects package endings cleanly, supports includeUnacknowledged, deduplicates acknowledgements, and falls back when description hits an unrevealed secret", async () => {
    const compiled = await compileAdventureToJsonV1({
      version: 1,
      prepMode: "full",
      themeId: "fantasy",
      genre: "Classic Fantasy",
      archetype: "Investigation & Mystery",
      scale: "One-Shot (Single Session)",
      tone: "Tense & Atmospheric",
      title: "Harbour Debt",
      summary: "Settle the dockside debt.",
      throughline: "Clear the dockside ledger before dusk.",
      hooks: ["Dockhands whisper near the sluice."],
      locations: [
        {
          id: "loc-dock",
          name: "Harbour Dock",
          act: 1,
          tier: "entry",
          isEntry: true,
          detailState: "detailed",
          connectsTo: [],
          description: "Timber pilings slick with salt.",
        },
      ],
      npcs: [],
      threats: [],
      discoveries: [],
      escalationBeats: [],
      climaxSetPieces: [],
      lockedTruth: {
        coldOpen: "Fog wraps the harbour.",
        initialSituation: "The toll house is dark.",
        primaryObjective: "Clear the dockside ledger",
        hiddenTruth:
          "UNREVEALED_CANARY_SECRET: The harbourmaster burned the tally.",
        midpointTurn: "A bell tolls from the reef.",
        assets: [],
      },
      complications: [],
      rewards: [],
      outcomes: [
        "Ledger Cleared: The dockhands witness the sealed audit.",
        "Secret Fallout: UNREVEALED_CANARY_SECRET: The harbourmaster burned the tally.",
      ],
      graph: { nodes: [], edges: [] },
    });
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;
    const pkg = compiled.package;
    const [safeEnding, leakyEnding] = pkg.endings;
    expect(safeEnding).toBeDefined();
    expect(leakyEnding).toBeDefined();

    const s = completionSession();
    s.sourcePackage = {
      packageId: pkg.id,
      version: pkg.version,
      formatVersion: pkg.formatVersion,
      hash: "a".repeat(64),
    };
    s.packageProgress = {
      sceneId: pkg.scenes[0]!.id,
      version: 1,
      records: [],
      events: [],
      reachedEndingIds: [safeEnding!.id],
    };
    s.turns = [
      committedTurn({
        id: "turn-1",
        sequence: 0,
        narration: "You settle the public audit at the quay.",
        reachedEndingId: safeEnding!.id,
      }),
    ];

    const selected = selectPendingAdventureCompletion(s, {
      sourcePackage: pkg,
    });
    expect(selected).toMatchObject({
      source: "ending",
      targetId: safeEnding!.id,
      result: "achieved",
      heading: "Ledger Cleared",
      epilogue: "The dockhands witness the sealed audit.",
      worldImpacts: ["The sluice was reopened.", "The compact was sealed."],
    });

    // Older ending turn still surfaces under includeUnacknowledged: true
    s.turns.push(
      committedTurn({
        id: "turn-2",
        sequence: 1,
        narration: "You linger by the quay.",
      }),
    );
    expect(
      selectPendingAdventureCompletion(s, { sourcePackage: pkg }),
    ).toBeNull();
    expect(
      selectPendingAdventureCompletion(s, {
        sourcePackage: pkg,
        includeUnacknowledged: true,
      })?.targetId,
    ).toBe(safeEnding!.id);

    // Acknowledging deduplicates it
    s.acknowledgedOutcomeIds = [selected!.eventId];
    expect(
      selectPendingAdventureCompletion(s, {
        sourcePackage: pkg,
        includeUnacknowledged: true,
      }),
    ).toBeNull();

    // Description overlapping an unrevealed secret falls back to safe turn narration
    s.packageProgress.reachedEndingIds = [safeEnding!.id, leakyEnding!.id];
    s.turns.push(
      committedTurn({
        id: "turn-3",
        sequence: 2,
        narration: "Smoke drifts above the empty customs yard as dawn breaks.",
        reachedEndingId: leakyEnding!.id,
      }),
    );
    const fallback = selectPendingAdventureCompletion(s, {
      sourcePackage: pkg,
    });
    expect(fallback?.targetId).toBe(leakyEnding!.id);
    expect(fallback?.epilogue).toBe(
      "Smoke drifts above the empty customs yard as dawn breaks.",
    );
    expect(fallback?.epilogue).not.toContain("UNREVEALED_CANARY_SECRET");
  });
});
