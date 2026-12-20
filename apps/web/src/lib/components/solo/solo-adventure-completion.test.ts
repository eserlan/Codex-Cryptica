import { describe, expect, it } from "vitest";
import {
  applyCompletedTurn,
  type AdventureSession,
  type AdventureTurnProposal,
} from "@codex/adventure-engine";
import { initialSession } from "#lib/stores/oracle/adventure-session.js";
import { deriveSoloPlayerView } from "./solo-player-view.js";
import { deriveSoloCompletionRecap } from "./solo-adventure-completion.svelte.js";

function makeProposal(
  narration: string,
  includeFacts = true,
): AdventureTurnProposal {
  return {
    kind: "complete",
    narration,
    visiblePatch: {
      location: { text: "Stone Quay", source: "provisional" },
      situation: { text: "The harbor bell rings.", source: "provisional" },
      objectives: { add: [], update: [], removeIds: [] },
      activeCharacters: {
        add: includeFacts
          ? [
              {
                text: "Ferryman Orin",
                source: "provisional",
                personId: "person-orin",
              },
            ]
          : [],
        update: [],
        removeIds: [],
      },
      knownFacts: {
        add: includeFacts
          ? [{ text: "The ferry dock is clear.", source: "provisional" }]
          : [],
        update: [],
        removeIds: [],
      },
      relationships: { add: [], update: [], removeIds: [] },
    },
    hiddenPatch: {
      secrets: {
        add: includeFacts
          ? [
              {
                text: "Orin secretly leads the Black Spire ring.",
                status: "hidden",
              },
            ]
          : [],
        update: [],
        removeIds: [],
      },
      gmThreads: {
        add: includeFacts
          ? [
              {
                text: "Black Spire ambush planned at dawn.",
                status: "hidden",
              },
            ]
          : [],
        update: [],
        removeIds: [],
      },
    },
    revealSecretIds: [],
    provisionalFacts: includeFacts
      ? [
          {
            kind: "person",
            name: "Ferryman Orin",
            summary: "Steady oarsman who knows the tides.",
            visibility: "player-visible",
          },
          {
            kind: "clue",
            name: "Brass ferry seal",
            summary: "Stamped with an anchor.",
            visibility: "player-visible",
          },
          {
            kind: "clue",
            name: "Smuggler ledger",
            summary: "Proves Black Spire controls the dock.",
            visibility: "gm-only",
          },
        ]
      : [],
    sourceRecordIds: [],
    suggestedActions: ["Inspect the bell", "Hail Orin", "Return to shore"],
    timeAdvance: {
      minutes: 25,
      cause: "Crossing the misty bay",
      developments: [],
    },
  };
}

function buildCompletedSession(
  options: { useOocFinishIntent?: boolean } = {},
): AdventureSession {
  const base = initialSession({
    vaultId: "vault-comp",
    title: "Bell of Stone Quay",
    premise: "Recover the harbor bell.",
    playerCharacter: {
      kind: "provisional",
      name: "Mara",
      description: "Night courier.",
    },
    now: "2026-12-20T05:00:00.000Z",
    idGenerator: () => "sess-comp",
  });
  let seq = 0;
  const t1 = applyCompletedTurn(
    base,
    makeProposal("Rain falls across Stone Quay.", true),
    {
      turnId: "turn-1",
      inputId: "in-1",
      playerAction: "Reach the dock",
      now: "2026-12-20T05:05:00.000Z",
    },
    "2026-12-20T05:05:00.000Z",
    () => `id-${++seq}`,
  );
  if (!t1.ok) throw new Error(t1.error);
  const t2 = applyCompletedTurn(
    t1.value,
    makeProposal("You lift the bell back onto its cradle.", false),
    {
      turnId: "turn-2",
      inputId: "in-2",
      playerAction: "Ring the harbor bell",
      now: "2026-12-20T05:30:00.000Z",
    },
    "2026-12-20T05:30:00.000Z",
    () => `id-${++seq}`,
  );
  if (!t2.ok) throw new Error(t2.error);
  const sourceTurnId = options.useOocFinishIntent ? "turn-1" : "turn-2";
  const supportingFactId = t2.value.visibleState.knownFacts[0]?.id;
  if (!supportingFactId) throw new Error("Missing supporting known fact");
  return {
    ...t2.value,
    emergentThreads: [
      {
        id: "thread-bell",
        title: "Restore the harbor bell",
        goal: "Restore the harbor bell",
        status: "resolved",
        outcome: {
          result: "achieved",
          reason: "The bell rings cleanly across Stone Quay.",
          sourceTurnId,
          supportingFactIds: [supportingFactId],
          supportingCommitmentIds: [],
          recordedAt: "2026-12-20T05:30:00.000Z",
          sequence: options.useOocFinishIntent ? 1 : 2,
          unresolvedConsequences: ["Who paid for the missing lantern oil?"],
        },
        provenance: "play",
        topicTokens: ["bell"],
        linkedPersonIds: [],
        linkedPlaceIds: [],
        linkedFactIds: [],
        linkedCommitmentIds: [],
        openQuestions: [],
        knownConsequences: ["Stone Quay is lit again."],
        gmOnlyDevelopments: ["Black Spire retreated north."],
        createdAtTurnId: "turn-1",
        updatedAtTurnId: sourceTurnId,
        turnCount: 2,
      },
    ],
    ...(options.useOocFinishIntent
      ? {
          oocExchanges: [
            {
              id: "ooc-finish",
              question: "Can we wrap up the story here?",
              answer: "Yes, this arc is complete.",
              status: "answered" as const,
              afterTurnCount: 2,
              lifecycleIntent: "finish-arc" as const,
              createdAt: "2026-12-20T05:31:00.000Z",
            },
          ],
        }
      : {}),
  };
}

describe("solo-adventure-completion", () => {
  it("builds spoiler-safe recap counts from revealed data and omits zero/missing fields", () => {
    const emptyBase = initialSession({
      vaultId: "vault-empty",
      title: "Quiet Harbor",
      premise: "Wait by the quay.",
      playerCharacter: { kind: "provisional", name: "Mara" },
      now: "2026-12-20T05:00:00.000Z",
      idGenerator: () => "sess-empty",
    });
    const emptyView = deriveSoloPlayerView({ session: emptyBase });
    const emptyRecap = deriveSoloCompletionRecap(emptyView);
    expect(emptyRecap.stats).toEqual([]);
    expect(emptyRecap.highlights).toEqual([]);

    const completed = buildCompletedSession();
    const view = deriveSoloPlayerView({ session: completed });
    const recap = deriveSoloCompletionRecap(view);
    expect(recap.stats.find((s) => s.id === "turns")?.value).toBe("2");
    expect(recap.stats.find((s) => s.id === "discoveries")?.value).toBe("2");
    expect(recap.stats.find((s) => s.id === "people")?.value).toBe("1");
    expect(recap.stats.find((s) => s.id === "elapsed")).toBeDefined();
    expect(recap.highlights.length).toBeLessThanOrEqual(3);
    expect(JSON.stringify(recap)).not.toContain("Black Spire");
    expect(JSON.stringify(recap)).not.toContain("Smuggler ledger");
  });

  it("surfaces unacknowledged completion on answered OOC finish-arc intent while keeping spoilers out", () => {
    const session = buildCompletedSession({ useOocFinishIntent: true });
    const view = deriveSoloPlayerView({ session });
    expect(view.completion).not.toBeNull();
    expect(view.completion?.heading).toContain("Restore the harbor bell");
    expect(JSON.stringify(view.completion)).not.toContain("Black Spire");
    expect(JSON.stringify(view.completion)).not.toContain("Smuggler ledger");
  });
});
