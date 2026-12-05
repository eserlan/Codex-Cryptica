import { describe, expect, it } from "bun:test";
import {
  DEFAULT_ORACLE_ADVENTURE_CONTEXT_CHARS,
  MAX_ORACLE_ADVENTURE_CONTEXT_CHARS,
  projectAdventurePlayContext,
  projectAdventurePlayContexts,
} from "./oracle-play-context";
import type { AdventureSession } from "./types";

function makeSession(
  overrides: Partial<AdventureSession> = {},
): AdventureSession {
  return {
    schemaVersion: 3,
    id: "adv-1",
    vaultId: "vault-1",
    title: "Shadows of Oakhaven",
    status: "active",
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-02T10:00:00.000Z",
    lastPlayedAt: "2026-12-02T10:00:00.000Z",
    revision: 4,
    playerCharacter: {
      name: "Kaelen",
      summary: "A wandering ranger.",
    },
    premise: "Investigate the missing bells of Oakhaven.",
    sourceRecords: [],
    storySoFar: {
      text: "Kaelen arrived in Oakhaven during a storm and questioned the bell-founder.",
      throughSequence: 3,
      updatedAt: "2026-12-02T10:00:00.000Z",
    },
    visibleState: {
      objectives: [],
      activeCharacters: [],
      knownFacts: [
        {
          id: "kf-1",
          text: "The bronze bell vanished at midnight.",
          turnId: "t-1",
          sequence: 1,
        },
      ],
      relationships: [],
    },
    hiddenState: {
      secrets: [
        {
          id: "sec-1",
          text: "The mayor melted the bell to pay smugglers.",
          revealCondition: "Confront the mayor with the ledger.",
          status: "hidden",
        },
      ],
      gmThreads: [
        {
          id: "gmt-1",
          text: "Smugglers move barges at the next new moon.",
          status: "hidden",
        },
      ],
    },
    provisionalFacts: [
      {
        id: "pf-1",
        kind: "person",
        name: "Bram",
        summary: "Nervous apprentice at the foundry.",
        visibility: "player-visible",
      },
      {
        id: "pf-2",
        kind: "clue",
        name: "Smuggler Ledger",
        summary: "Hidden beneath the mayor's floorboards.",
        visibility: "gm-only",
      },
    ],
    emergentThreads: [
      {
        id: "et-1",
        title: "Missing Bronze Bell",
        goal: "Recover the Oakhaven bell",
        status: "open",
        provenance: "play",
        topicTokens: ["bell", "oakhaven"],
        linkedPersonIds: [],
        linkedPlaceIds: [],
        linkedFactIds: [],
        linkedCommitmentIds: [],
        openQuestions: ["Who hired the river barge?"],
        knownConsequences: ["The watchtower cannot sound alarms."],
        gmOnlyDevelopments: ["The mayor plans to flee before dawn."],
        createdAtTurnId: "t-1",
        updatedAtTurnId: "t-2",
        turnCount: 2,
      },
    ],
    scenarioCollection: {
      version: 1,
      focusedScenarioId: "sc-1",
      items: [
        {
          id: "sc-1",
          version: 1,
          origin: { kind: "manual" },
          goal: "Expose the Foundry Conspiracy",
          status: "active",
          stage: "actionable-clue",
          playerVisible: {
            rumour: "Strange cart tracks lead from the belfry.",
            lead: "Inspect the old foundry.",
          },
          gmOnly: {
            truth: "The foundry furnace was lit at 2 AM.",
            ifInvestigated: "Ash samples match river coal.",
          },
          events: [
            {
              id: "ev-1",
              kind: "discovery",
              visibility: "gm",
              text: "Bram hid the casting tongs.",
              at: "2026-12-02T09:00:00.000Z",
            },
          ],
          knowledge: "heard",
          anchorRefs: [],
          revealedSecretIds: [],
          secretBindings: { truth: "sec-1", eventIds: {} },
        },
      ],
    },
    places: [
      {
        id: "pl-1",
        name: "Oakhaven Belfry",
        relation: "center of town",
        aliases: ["Old Tower"],
      },
    ],
    currentPlaceId: "pl-1",
    turns: [],
    pendingRoll: null,
    dicePresets: [],
    resourceCounters: [],
    ...overrides,
  };
}

describe("projectAdventurePlayContext", () => {
  it("labels output as [Adventure Play — provisional] and includes visible + GM-only fields", () => {
    const projected = projectAdventurePlayContext(makeSession());

    expect(projected).toContain("[Adventure Play — provisional]");
    expect(projected).toContain("Adventure: Shadows of Oakhaven (active)");
    expect(projected).toContain(
      "Kaelen arrived in Oakhaven during a storm and questioned the bell-founder.",
    );
    expect(projected).toContain("The bronze bell vanished at midnight.");
    expect(projected).toContain("The mayor melted the bell to pay smugglers.");
    expect(projected).toContain("Smugglers move barges at the next new moon.");
    expect(projected).toContain("The foundry furnace was lit at 2 AM.");
    expect(projected).toContain("Ash samples match river coal.");
    expect(projected).toContain("Bram hid the casting tongs.");
    expect(projected).toContain("Missing Bronze Bell");
    expect(projected).toContain("The mayor plans to flee before dawn.");
    expect(projected).toContain("Smuggler Ledger");
    expect(projected).toContain("Oakhaven Belfry (current)");
    expect(projected.length).toBeLessThanOrEqual(
      DEFAULT_ORACLE_ADVENTURE_CONTEXT_CHARS,
    );
  });

  it("truncates cleanly within the specified maxChars budget", () => {
    const longStory = "A".repeat(5000);
    const projected = projectAdventurePlayContext(
      makeSession({
        storySoFar: {
          text: longStory,
          throughSequence: 10,
          updatedAt: "2026-12-02T10:00:00.000Z",
        },
      }),
      { maxChars: 400 },
    );

    expect(projected.length).toBeLessThanOrEqual(400);
    expect(projected).toContain("[Adventure Play — provisional]");
    expect(projected.endsWith("…")).toBe(true);
  });

  it("excludes superseded and dismissed provisional facts", () => {
    const projected = projectAdventurePlayContext(
      makeSession({
        dismissedProvisionalFactIds: ["pf-dismissed"],
        provisionalFacts: [
          {
            id: "pf-active",
            kind: "clue",
            name: "Active Clue",
            summary: "Still relevant.",
            visibility: "player-visible",
          },
          {
            id: "pf-dismissed",
            kind: "clue",
            name: "Dismissed Clue",
            summary: "Should not appear.",
            visibility: "player-visible",
          },
          {
            id: "pf-superseded",
            kind: "clue",
            name: "Old Clue",
            summary: "Replaced.",
            visibility: "player-visible",
            supersededById: "pf-active",
          },
        ],
      }),
    );

    expect(projected).toContain("Active Clue");
    expect(projected).not.toContain("Dismissed Clue");
    expect(projected).not.toContain("Old Clue");
  });
});

describe("projectAdventurePlayContexts", () => {
  it("returns undefined for empty session lists", () => {
    expect(projectAdventurePlayContexts([])).toBeUndefined();
  });

  it("combines multiple sessions within MAX_ORACLE_ADVENTURE_CONTEXT_CHARS", () => {
    const s1 = makeSession({ id: "adv-1", title: "First Adventure" });
    const s2 = makeSession({
      id: "adv-2",
      title: "Second Adventure",
      storySoFar: {
        text: "B".repeat(4000),
        throughSequence: 5,
        updatedAt: "2026-12-02T11:00:00.000Z",
      },
    });

    const combined = projectAdventurePlayContexts([s1, s2]);
    expect(combined).toBeDefined();
    expect(combined!).toContain("First Adventure");
    expect(combined!).toContain("Second Adventure");
    expect(combined!.length).toBeLessThanOrEqual(
      MAX_ORACLE_ADVENTURE_CONTEXT_CHARS,
    );
  });
});
